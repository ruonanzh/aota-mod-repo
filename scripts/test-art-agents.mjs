import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import register from "../.pi/lib/artist-preview.ts";
import { decodePng } from "../.pi/lib/art-png.ts";
import { encodeGridPng } from "../tools/art-grid/grid.ts";

const root = resolve(import.meta.dirname, "..");
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "aota-artist-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const tools = new Map();
  register({ registerTool: (tool) => tools.set(tool.name, tool) });
  writeFileSync(join(cwd, "palette.txt"), "#111412\n#fdd769\n");
  return {
    cwd,
    call: (name, params) => tools.get(name).execute("test", params, undefined, undefined, { cwd }),
  };
}
function block(name, w, h, painted) {
  const rows = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => (painted(x, y) ? "g" : ".")).join(""),
  );
  return [
    "palette example",
    ". = transparent",
    "g = #FDD769",
    `sprite ${name} ${w}x${h}`,
    ...rows,
    "end",
  ].join("\n");
}

test("the checkout ships three project art writers and resolves their private tools and reading paths", () => {
  const settings = JSON.parse(readFileSync(join(root, ".pi/settings.json")));
  assert.deepEqual(settings.packages, ["./vendor/pi-subagents"]);
  const profiles = join(root, ".pi/agents");
  const expected = {
    "portrait-artist": "read, write, edit, bash, grep, codemode, preview_aota_portrait",
    "icon-grid-artist": "read, write, edit, bash, grep, codemode, preview_aota_grid",
    "battle-grid-artist": "read, write, edit, bash, grep, codemode, preview_aota_grid",
  };
  assert.deepEqual(
    readdirSync(profiles).sort(),
    Object.keys(expected)
      .map((n) => n + ".md")
      .sort(),
  );
  for (const [name, tools] of Object.entries(expected)) {
    const text = readFileSync(join(profiles, name + ".md"), "utf8");
    assert.equal(/^tools: (.+)$/m.exec(text)[1], tools);
    assert.match(text, /^acceptanceRole: writer$/m);
    const extension = /^subagentOnlyExtensions: (.+)$/m.exec(text)[1];
    assert.doesNotThrow(() => readFileSync(resolve(profiles, extension)));
    const required = /^defaultReads:\n  - (.+)$/m.exec(text)[1];
    assert.doesNotThrow(() => readFileSync(join(root, required)));
  }
});
test("a child previews the final Zodiac outline and reports a wrong slot or malformed block", async (t) => {
  const { cwd, call } = fixture(t);
  const params = {
    grid: block("one", 16, 16, (x, y) => (x === 0 && y === 0) || (x === 8 && y === 8)),
    block: "one",
    kind: "zodiac-symbol",
    palette: "palette.txt",
    outline: "#111412",
  };
  const result = await call("preview_aota_grid", params);
  assert.equal(result.details.ok, true);
  const img = decodePng(Buffer.from(result.content[1].data, "base64"));
  const at = (x, y) => [...img.rgba.subarray((16 * y + x) * 4, (16 * y + x) * 4 + 4)];
  assert.deepEqual(at(0, 0), [17, 20, 18, 255]);
  assert.deepEqual(at(7, 7), [17, 20, 18, 255]);
  assert.deepEqual(at(8, 8), [253, 215, 105, 255]);
  assert.equal((await call("preview_aota_grid", { ...params, kind: "scroll" })).details.ok, false);
  await assert.rejects(call("preview_aota_grid", { ...params, grid: "bad" }), /INVALID_GRID/);
  await assert.rejects(
    call("preview_aota_grid", { ...params, palette: join(root, "mod-repo.json") }),
    /INVALID_PATH/,
  );
  assert.deepEqual(readdirSync(cwd), ["palette.txt"]);
});
test("Grid file previews read the whole workspace sheet and match inline previews", async (t) => {
  const { cwd, call } = fixture(t);
  const name = "battle clips.sprite";
  const prefix = block("idle", 96, 96, (x, y) => x === y);
  const sheet = Array.from({ length: 8 }, (_, i) => prefix.replace("sprite idle ", `sprite idle_${i} `)).join("\n");
  assert(Buffer.byteLength(sheet) > 64 * 1024);
  writeFileSync(join(cwd, name), sheet);
  const preview = (grid) => call("preview_aota_grid", { grid, block: "idle_7", palette: "palette.txt", kind: "frame" });
  const inline = await preview(sheet);
  assert.equal(inline.details.ok, true);
  assert.deepEqual(await preview(name), inline);
  assert.deepEqual(await preview(join(cwd, name)), inline);
  await assert.rejects(preview("missing.sprite"), /INVALID_PATH/);
  const outside = fixture(t);
  writeFileSync(join(outside.cwd, name), sheet);
  await assert.rejects(preview(join(outside.cwd, name)), /INVALID_PATH/);
  writeFileSync(join(cwd, name), sheet.replace("sprite idle_7 96x96", "sprite idle_7 95x96"));
  await assert.rejects(preview(name), /INVALID_GRID: .*battle clips\.sprite:.*long row/);
  assert.deepEqual(await preview(sheet), inline);
});
test(
  "portrait, face and symbol previews honour the mirrored crop and leave no workspace output",
  {
    skip: !(
      (process.platform === "darwin" && process.arch === "arm64") ||
      (process.platform === "win32" && process.arch === "x64")
    ),
  },
  async (t) => {
    const { cwd, call } = fixture(t);
    const rgba = Buffer.alloc(172 * 212 * 4);
    for (let y = 0; y < 64; y++)
      for (let x = 9; x < 39; x++) rgba.set([253, 215, 105, 255], 4 * (y * 172 + x));
    writeFileSync(join(cwd, "concept.png"), encodeGridPng({ width: 172, height: 212, rgba }));
    const params = {
      concept: "concept.png",
      palette: "palette.txt",
      mirror: true,
      portraitRect: [0, 0, 172, 212],
      faceOrigin: [124, 0],
      outline: "#111412",
    };
    const result = await call("preview_aota_portrait", params);
    assert.equal(result.details.ok, true, JSON.stringify(result.content[0]));
    const images = result.content.slice(1).map((i) => decodePng(Buffer.from(i.data, "base64")));
    assert.deepEqual(
      images.map((i) => [i.width, i.height]),
      [
        [172, 212],
        [48, 48],
        [16, 16],
      ],
    );
    assert.equal(images[0].rgba[3], 0);
    assert.equal(images[0].rgba[4 * 140 + 3], 255);
    await assert.rejects(call("preview_aota_portrait", { ...params, faceOrigin: [125, 0] }), /INVALID_CROP/);
    assert.deepEqual(readdirSync(cwd).sort(), ["concept.png", "palette.txt"]);
  },
);
