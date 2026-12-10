import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { basename, join } from "node:path";
import test from "node:test";

let imports = 0;

async function fixture(t, platform = "darwin", arch = "arm64") {
  const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");
  const originalArch = Object.getOwnPropertyDescriptor(process, "arch");
  Object.defineProperty(process, "platform", { ...originalPlatform, value: platform });
  Object.defineProperty(process, "arch", { ...originalArch, value: arch });
  const windows = platform === "win32";
  const directory = join(import.meta.dirname, "../vendor/ffmpeg", windows ? "windows-x64" : "macos-arm64");
  const system = windows ? { ffmpeg: "ffmpeg.exe", ffprobe: "ffprobe.exe" } : { ffmpeg: "ffmpeg", ffprobe: "ffprobe" };
  const bundled = { ffmpeg: join(directory, system.ffmpeg), ffprobe: join(directory, system.ffprobe) };
  const manifest = join(directory, "checksums.json");
  const files = new Map(Object.values(bundled).map(path => [path, Buffer.from(basename(path))]));
  const digest = path => createHash("sha256").update(files.get(path)).digest("hex");
  files.set(manifest, Buffer.from(JSON.stringify({
    [system.ffmpeg]: digest(bundled.ffmpeg), [system.ffprobe]: digest(bundled.ffprobe),
  })));
  const available = new Map([...Object.values(system), ...Object.values(bundled)]
    .map(path => [path, basename(path, ".exe") + " version fixture\n"]));
  const launched = [];
  const missing = () => Object.assign(new Error("Missing fixture file"), { code: "ENOENT" });
  t.mock.method(fs, "readFile", async (file, options) => {
    assert.equal(typeof file, "string");
    if (!files.has(file)) throw missing();
    const bytes = files.get(file);
    return options?.encoding ? bytes.toString(options.encoding) : bytes;
  });
  const originalExecFile = childProcess.execFile;
  childProcess.execFile = (file, args, _options, callback) => {
    assert.deepEqual(args, ["-version"]);
    launched.push(file);
    queueMicrotask(() => available.has(file) ? callback(null, { stdout: available.get(file), stderr: "" }) : callback(missing()));
  };
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    childProcess.execFile = originalExecFile;
    syncBuiltinESMExports();
    Object.defineProperty(process, "platform", originalPlatform);
    Object.defineProperty(process, "arch", originalArch);
  });

  const { findVideoDecoder } = await import(`../.pi/lib/battle-video-decode.ts?test=${++imports}`);
  return { findVideoDecoder, system, bundled, files, manifest, available, launched };
}

for (const [platform, arch] of [["darwin", "arm64"], ["win32", "x64"]]) {
  test(`checks and prefers the bundled decoder on ${platform}/${arch}`, async t => {
    const { findVideoDecoder, bundled, launched } = await fixture(t, platform, arch);
    assert.deepEqual(await findVideoDecoder(), bundled);
    assert.deepEqual(launched.sort(), Object.values(bundled).sort());
  });
}

for (const damage of ["missing manifest", "invalid manifest", "missing ffprobe", "tampered ffprobe"]) {
  test(`uses the system pair without launching a bundle with ${damage}`, async t => {
    const { findVideoDecoder, bundled, files, manifest, system, launched } = await fixture(t);
    if (damage === "missing manifest") files.delete(manifest);
    if (damage === "invalid manifest") files.set(manifest, Buffer.from("{"));
    if (damage === "missing ffprobe") files.delete(bundled.ffprobe);
    if (damage === "tampered ffprobe") files.set(bundled.ffprobe, Buffer.from("changed"));
    assert.deepEqual(await findVideoDecoder(), system);
    assert.deepEqual(launched.sort(), Object.values(system).sort());
  });
}

test("falls back when a verified program does not identify itself correctly", async t => {
  const { findVideoDecoder, system, bundled, available, launched } = await fixture(t);
  available.set(bundled.ffprobe, "ffmpeg version fixture\n");
  assert.deepEqual(await findVideoDecoder(), system);
  assert.deepEqual(launched.slice(0, 2).sort(), Object.values(bundled).sort());
});

test("preserves the macOS Homebrew fallback and missing-dependency result", async t => {
  const { findVideoDecoder, files, manifest, available, system } = await fixture(t);
  files.delete(manifest);
  available.clear();
  await assert.rejects(findVideoDecoder(), /VIDEO_DECODER_REQUIRED/);
  const homebrew = { ffmpeg: join("/opt/homebrew/bin", system.ffmpeg), ffprobe: join("/opt/homebrew/bin", system.ffprobe) };
  available.set(homebrew.ffmpeg, "ffmpeg version fixture\n");
  available.set(homebrew.ffprobe, "ffprobe version fixture\n");
  assert.deepEqual(await findVideoDecoder(), homebrew);
});

test("retains the system fallback for platforms that have no bundled pair", async t => {
  const { findVideoDecoder, system, launched } = await fixture(t, "darwin", "x64");
  assert.deepEqual(await findVideoDecoder(), system);
  assert.deepEqual(launched.sort(), Object.values(system).sort());
});
