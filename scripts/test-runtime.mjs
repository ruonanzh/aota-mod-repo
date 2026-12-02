import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs, {
  chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const source = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = realpathSync(mkdtempSync(join(tmpdir(), "aota-runtime-")));
const nativePlatform = process.platform;
const nativeArch = Object.getOwnPropertyDescriptor(process, "arch");
const testMac = nativePlatform === "win32" ? test.skip : test;
const nativeHome = process.env.HOME;
const nativeProfile = process.env.USERPROFILE;
const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform");

after(() => {
  Object.defineProperty(process, "platform", platformDescriptor);
  Object.defineProperty(process, "arch", nativeArch);
  if (nativeHome === undefined) delete process.env.HOME;
  else process.env.HOME = nativeHome;
  if (nativeProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = nativeProfile;
  rmSync(root, { recursive: true, force: true });
});

function write(path, data, mode) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data, { mode });
}

for (const directory of ["extensions", "lib"]) {
  const to = join(root, ".pi", directory);
  cpSync(join(source, ".pi", directory), to, { recursive: true });
  for (const name of readdirSync(to).filter((name) => name.endsWith(".ts"))) {
    const path = join(to, name);
    const code = readFileSync(path, "utf8").replace(/(from\s+")(\.\.?\/[^"]+?)(")/g, (_, head, spec, tail) =>
      head + spec + (/\.\w+$/.test(spec) ? "" : ".ts") + tail);
    writeFileSync(path, code);
  }
}

write(join(root, "node_modules", "typebox", "package.json"), '{"type":"module","main":"index.js"}');
write(join(root, "node_modules", "typebox", "index.js"), "export const Type = { Object: (schema) => schema };");
const tools = new Map();
for (const name of ["runtime-check", "runtime-install"]) {
  const extension = await import(pathToFileURL(join(root, ".pi", "extensions", name + ".ts")));
  extension.default({ registerTool: (tool) => tools.set(tool.name, tool) });
}

const gameExe = {
  mac: "astrals_game.app/Contents/MacOS/Attack of the Astrals",
  windows: "astrals_game.exe",
};
const modPath = {
  mac: "astrals_game.app/Contents/MacOS/GDPatch/mods",
  windows: "GDPatch/mods",
};
const loaderNames = { mac: "libgdpatch_loader.dylib", windows: "gdpatch_loader.dll" };
const loaderPaths = {
  mac: "astrals_game.app/Contents/MacOS/GDPatch/libgdpatch_loader.dylib",
  windows: "winmm.dll",
};
const accountId = "17";
const account = "76561197960265745";
const otherAccount = "76561197960265746";
const bytes = "stand-in for the bundled GDPatch asset";
const sha256 = createHash("sha256").update(bytes).digest("hex");
const previousBytes = "stand-in for the previous GDPatch asset";
const previousSha256 = createHash("sha256").update(previousBytes).digest("hex");
const appId = "3991790";
const shellQuote = (text) => '"' + text.replace(/["\\$`]/g, "\\$&") + '"';
const vdfOption = (option, id = appId) => [
  '"UserLocalConfigStore" {',
  '  "Software" { "Valve" { "Steam" { "apps" {',
  '    "9999999" { "LaunchOptions" "-other" }',
  `    "${id}" { "LaunchOptions" ${JSON.stringify(option)} "Unrelated" "keep" }`,
  '  } } } }',
  '}',
].join("\n");

function fixture(platform) {
  Object.defineProperty(process, "arch", { ...nativeArch, value: platform === "mac" ? "arm64" : "x64" });
  Object.defineProperty(process, "platform", { ...platformDescriptor, value: platform === "mac" ? "darwin" : "win32" });
  const cwd = mkdtempSync(join(root, "workspace-"));
  const gameDir = join(cwd, "Steam library", "Attack of the Astrals");
  process.env.HOME = join(cwd, "steam-home");
  process.env.USERPROFILE = process.env.HOME;
  const steam = join(process.env.HOME, "Library", "Application Support", "Steam");
  const localConfig = join(steam, "userdata", accountId, "config", "localconfig.vdf");
  const options = join(steam, "config", "loginusers.vdf");
  const registry = join(steam, "registry.vdf");
  const loader = join(gameDir, loaderPaths[platform]);
  const mods = join(gameDir, modPath[platform]);
  const disabled = join(dirname(mods), "disabled");
  const launcher = join(gameDir, "GDPatchLauncher.app");
  const launcherExe = join(launcher, "Contents", "MacOS", "start-astrals");
  const launcherOption = `${shellQuote(launcher)} %command%`;
  const statePath = join(cwd, ".gamer-agent.local.json");
  const vendor = join(cwd, "vendor", "gdpatch");
  const vendorLoader = join(vendor, loaderNames[platform]);
  write(join(cwd, "mod-repo.json"), JSON.stringify({
    version: 1,
    modType: "godot-gdpatch",
    game: { name: "Attack of the Astrals", executable: gameExe, steamAppId: appId },
    modInstall: { relativeTo: "gameDir", path: modPath },
    workshop: { supported: false },
    runtime: { version: "0.2.4", vendorDir: "vendor/gdpatch", platforms: {
      [platform]: {
        loaderFile: loaderNames[platform],
        loaderPath: loaderPaths[platform],
        sha256,
        previousSha256,
        buildLabel: "AOTA macOS save fix",
        ...(platform === "mac" ? { launcherPath: "GDPatchLauncher.app" } : {}),
      },
    } },
  }));
  write(statePath, JSON.stringify({ gameDir, modInstallDir: join(cwd, "stale-mod-directory") }));
  write(join(gameDir, gameExe[platform]), "game marker", 0o755);
  write(vendorLoader, bytes);
  if (platform === "mac") {
    cpSync(join(source, "vendor", "gdpatch", "GDPatchLauncher.app"), join(vendor, "GDPatchLauncher.app"), { recursive: true });
    write(options, `"users" { "${account}" { "AccountName" "current" "AutoLogin" "1" } }`);
    write(registry, '"Registry" { "HKCU" { "Software" { "Valve" { "Steam" { "AutoLoginUser" "current" } } } } }');
    write(localConfig, vdfOption("-windowed"));
  }
  async function run(name) {
    const result = await tools.get(name).execute("test-runtime", {}, undefined, undefined, { cwd });
    return { text: result.content.map(({ text }) => text).join("\n"), details: result.details };
  }
  return {
    cwd, gameDir, steam, options, registry, localConfig, statePath, vendorLoader, loader,
    mods, disabled, launcher, launcherExe, launcherOption,
    check: () => run("check_runtime"),
    install: () => run("install_runtime"),
  };
}

testMac("macOS read-only check reports every missing prerequisite", async () => {
  const f = fixture("mac");
  const before = readFileSync(f.statePath);
  const result = await f.check();
  assert.equal(result.details.ok, false);
  for (const path of [f.loader, f.mods, f.disabled, f.launcher]) assert.ok(result.text.includes(path), result.text);
  assert.match(result.text, /Steam launch option/i);
  assert.equal(existsSync(f.loader), false);
  assert.equal(existsSync(f.launcher), false);
  assert.deepEqual(readFileSync(f.statePath), before);
});

testMac("macOS setup installs scoped assets and awaits the current account's Steam option", async () => {
  const f = fixture("mac");
  const previousConfig = readFileSync(f.localConfig);
  const installed = await f.install();
  assert.match(installed.text, /^PARTIAL:/);
  assert.equal(installed.details.ok, false);
  assert.ok(installed.text.includes(f.launcherOption), installed.text);
  assert.equal(readFileSync(f.loader, "utf8"), bytes);
  assert.equal(lstatSync(f.mods).isDirectory(), true);
  assert.equal(lstatSync(f.disabled).isDirectory(), true);
  assert.ok(lstatSync(f.launcherExe).mode & 0o111);
  assert.deepEqual(readFileSync(f.localConfig), previousConfig);
  assert.equal(existsSync(join(f.cwd, "stale-mod-directory")), false);

  write(f.localConfig, vdfOption(f.launcherOption, "9999998"));
  assert.equal((await f.check()).details.ok, false);
  write(f.localConfig, vdfOption(f.launcherOption + " -windowed"));
  assert.match((await f.check()).text, /^PASS:/);

  const state = readFileSync(f.statePath);
  const config = readFileSync(f.localConfig);
  write(join(f.mods, "active", "gdpatch_mod.toml"), "enabled");
  write(join(f.disabled, "inactive", "gdpatch_mod.toml"), "disabled");
  const oldTimes = [f.loader, f.launcherExe].map((path) => lstatSync(path).mtimeMs);
  assert.match((await f.install()).text, /^PASS:/);
  assert.deepEqual([f.loader, f.launcherExe].map((path) => lstatSync(path).mtimeMs), oldTimes);
  assert.deepEqual(readFileSync(f.statePath), state);
  assert.deepEqual(readFileSync(f.localConfig), config);
  assert.equal(readFileSync(join(f.mods, "active", "gdpatch_mod.toml"), "utf8"), "enabled");
  assert.equal(readFileSync(join(f.disabled, "inactive", "gdpatch_mod.toml"), "utf8"), "disabled");
});

testMac("macOS launch readiness ignores another account and rejects ambiguous account selection", async () => {
  const f = fixture("mac");
  await f.install();
  write(f.options, `"users" { "${account}" { "MostRecent" "0" } "${otherAccount}" { "MostRecent" "1" } }`);
  write(f.registry, '"Registry" {}');
  write(f.localConfig, vdfOption(f.launcherOption));
  assert.equal((await f.check()).details.ok, false);
  const otherConfig = join(f.steam, "userdata", String(Number(accountId) + 1), "config", "localconfig.vdf");
  write(otherConfig, vdfOption(f.launcherOption));
  assert.equal((await f.check()).details.ok, true);

  write(otherConfig, vdfOption(f.launcherOption + " -windowed; echo unexpected"));
  assert.equal((await f.check()).details.ok, false);
  write(otherConfig, vdfOption(f.launcherOption));
  write(f.options, `"users" { "${account}" { "MostRecent" "1" } "${otherAccount}" { "MostRecent" "1" } }`);
  assert.equal((await f.check()).details.ok, false);
});

testMac("macOS checks and upgrades the previous loader without touching mods or saves", async () => {
  const f = fixture("mac");
  write(f.localConfig, vdfOption(f.launcherOption));
  assert.match((await f.install()).text, /^PASS:/);
  write(f.loader, previousBytes);
  const kept = [
    [join(f.mods, "active", "gdpatch_mod.toml"), "enabled"],
    [join(f.disabled, "inactive", "gdpatch_mod.toml"), "disabled"],
    [join(f.cwd, "saves", "player_run.save"), "existing save"],
  ];
  for (const [path, content] of kept) write(path, content);
  const config = readFileSync(f.localConfig);
  const state = readFileSync(f.statePath);
  const before = lstatSync(f.loader);

  const checked = await f.check();
  assert.match(checked.text, /^FAIL:/);
  assert.match(checked.text, /update/i);
  assert.match(checked.text, /NEXT:.*install_runtime/);
  assert.deepEqual(checked.details.changed, []);
  assert.equal(readFileSync(f.loader, "utf8"), previousBytes);
  assert.equal(lstatSync(f.loader).ino, before.ino);

  const installed = await f.install();
  assert.match(installed.text, /^PASS: GDPatch 0\.2\.4 \(AOTA macOS save fix\)/);
  assert.doesNotMatch(installed.text, /disposable save/);
  assert.deepEqual(installed.details.changed, [f.loader]);
  assert.equal(readFileSync(f.loader, "utf8"), bytes);
  const updated = lstatSync(f.loader);
  assert.notEqual(updated.ino, before.ino);
  assert.equal((await f.check()).details.ok, true);
  assert.deepEqual((await f.install()).details.changed, []);
  assert.equal(lstatSync(f.loader).ino, updated.ino);
  assert.equal(lstatSync(f.loader).mtimeMs, updated.mtimeMs);
  assert.deepEqual(readFileSync(f.localConfig), config);
  assert.deepEqual(readFileSync(f.statePath), state);
  for (const [path, content] of kept) assert.equal(readFileSync(path, "utf8"), content);
});

testMac("macOS preserves unknown, linked and previous loaders when replacement is unsafe", async () => {
  const f = fixture("mac");
  write(f.loader, "foreign loader");
  assert.match((await f.install()).text, /mismatch/i);
  assert.equal(readFileSync(f.loader, "utf8"), "foreign loader");

  rmSync(f.loader);
  const target = join(f.cwd, "outside-game", "previous-loader");
  write(target, previousBytes);
  symlinkSync(target, f.loader);
  assert.match((await f.install()).text, /symbolic link/i);
  assert.equal(lstatSync(f.loader).isSymbolicLink(), true);
  assert.equal(readFileSync(target, "utf8"), previousBytes);

  rmSync(f.loader);
  write(f.loader, previousBytes);
  write(f.vendorLoader, "corrupt bundled loader");
  assert.match((await f.install()).text, /Bundled asset.*SHA-256 mismatch/i);
  assert.equal(readFileSync(f.loader, "utf8"), previousBytes);
  assert.equal(existsSync(f.mods), false);
  assert.equal(existsSync(f.launcher), false);
});

testMac("macOS rechecks the installed loader after staging the upgrade", async () => {
  for (const replacement of [bytes, "concurrent foreign loader"]) {
    const f = fixture("mac");
    write(f.localConfig, vdfOption(f.launcherOption));
    assert.match((await f.install()).text, /^PASS:/);
    write(f.loader, previousBytes);
    const copyFileSync = fs.copyFileSync;
    try {
      fs.copyFileSync = function (source, ...args) {
        copyFileSync(source, ...args);
        if (source === f.vendorLoader) write(f.loader, replacement);
      };
      syncBuiltinESMExports();
      const result = await f.install();
      assert.equal(result.details.ok, replacement === bytes, result.text);
      assert.deepEqual(result.details.changed, []);
      assert.equal(readFileSync(f.loader, "utf8"), replacement);
    } finally {
      fs.copyFileSync = copyFileSync;
      syncBuiltinESMExports();
    }
  }
});

testMac("macOS preserves a loader replaced while it was being checked for upgrade", async () => {
  const f = fixture("mac");
  write(f.localConfig, vdfOption(f.launcherOption));
  assert.match((await f.install()).text, /^PASS:/);
  write(f.loader, previousBytes);
  const target = join(f.cwd, "outside-game", "previous-loader");
  write(target, previousBytes);
  const open = fs.openSync;
  let loaderOpens = 0;
  try {
    fs.openSync = function (path, ...args) {
      const fd = open(path, ...args);
      if (path === f.loader && ++loaderOpens === 2) {
        rmSync(f.loader);
        symlinkSync(target, f.loader);
      }
      return fd;
    };
    syncBuiltinESMExports();
    const result = await f.install();
    assert.match(result.text, /^FAIL:/);
    assert.match(result.text, /symbolic link/i);
    assert.deepEqual(result.details.changed, []);
    assert.equal(lstatSync(f.loader).isSymbolicLink(), true);
    assert.equal(readFileSync(target, "utf8"), previousBytes);
  } finally {
    fs.openSync = open;
    syncBuiltinESMExports();
  }
});

testMac("macOS preserves a foreign launcher and reports a modified launch script", async () => {
  const f = fixture("mac");
  write(f.launcherExe, "foreign launcher");
  assert.match((await f.install()).text, /^FAIL:/);
  assert.equal(readFileSync(f.launcherExe, "utf8"), "foreign launcher");
  assert.equal(existsSync(f.loader), false);
  rmSync(f.launcher, { recursive: true });
  assert.match((await f.install()).text, /^PARTIAL:/);
  write(f.localConfig, vdfOption(f.launcherOption));
  chmodSync(f.launcherExe, 0o644);
  assert.match((await f.check()).text, /executable/i);
  chmodSync(f.launcherExe, 0o755);
  write(f.launcherExe, "changed script");
  assert.match((await f.check()).text, /mismatch/i);
  assert.match((await f.install()).text, /^FAIL:/);
  assert.equal(readFileSync(f.launcherExe, "utf8"), "changed script");
});

test("Windows copies the pinned loader to winmm.dll and fills missing directories only", async () => {
  const f = fixture("windows");
  assert.match((await f.check()).text, /^FAIL:/);
  assert.match((await f.install()).text, /^PASS: GDPatch 0\.2\.4 files are ready\./);
  assert.match((await f.check()).text, /^PASS:/);
  assert.equal(readFileSync(f.loader, "utf8"), bytes);
  write(join(f.mods, "player-mod", "keep.txt"), "mod data");
  rmSync(f.disabled, { recursive: true });
  const loaderTime = lstatSync(f.loader).mtimeMs;
  const again = await f.install();
  assert.match(again.text, /^PASS:/);
  assert.ok(again.text.includes(f.disabled), again.text);
  assert.equal(lstatSync(f.loader).mtimeMs, loaderTime);
  assert.equal(readFileSync(join(f.mods, "player-mod", "keep.txt"), "utf8"), "mod data");
  assert.deepEqual(readdirSync(f.disabled), []);
});

test("Windows preserves a DLL with the previous checksum and rejects a corrupt bundled DLL", async () => {
  const f = fixture("windows");
  write(f.loader, previousBytes);
  assert.ok((await f.check()).text.includes(f.loader));
  assert.match((await f.install()).text, /^FAIL:/);
  assert.equal(readFileSync(f.loader, "utf8"), previousBytes);
  assert.equal(existsSync(f.mods), false);
  rmSync(f.loader);
  write(f.vendorLoader, "corrupt vendor DLL");
  assert.match((await f.install()).text, /^FAIL:/);
  assert.equal(existsSync(f.loader), false);
  assert.equal(existsSync(f.mods), false);
});

test("runtime installs only under a valid recorded game directory", async () => {
  const f = fixture("windows");
  rmSync(join(f.gameDir, gameExe.windows));
  assert.match((await f.install()).text, /^FAIL:/);
  assert.equal(existsSync(f.loader), false);
  assert.equal(existsSync(f.mods), false);
  assert.equal(existsSync(f.disabled), false);
});

testMac("a symlinked runtime directory cannot redirect writes outside the game", async () => {
  const f = fixture("mac");
  const external = join(f.cwd, "outside-game");
  mkdirSync(external);
  symlinkSync(external, dirname(f.mods), "dir");
  const result = await f.install();
  assert.match(result.text, /^FAIL:/);
  assert.match(result.text, /symbolic link/i);
  assert.deepEqual(readdirSync(external), []);
});

testMac("an Intel macOS process cannot approve the Apple Silicon-only loader", async () => {
  const arch = Object.getOwnPropertyDescriptor(process, "arch");
  const f = fixture("mac");
  try {
    Object.defineProperty(process, "arch", { ...arch, value: "x64" });
    const result = await f.install();
    assert.match(result.text, /^FAIL:.*Apple Silicon/);
    assert.equal(existsSync(f.loader), false);
  } finally {
    Object.defineProperty(process, "arch", arch);
  }
});
