import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  rmSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import {
  newRunDirectory,
  copyTestGame,
  prepareLaunch,
  checkSteamProcesses,
} from "../tools/headless-test/platform.mjs";
import { checkResult, requireHeadlessNodeVersion } from "../tools/headless-test/run.mjs";

test("the headless runner follows the desktop Node.js minimum", () => {
  assert.throws(() => requireHeadlessNodeVersion("22.18.0"), /Node\.js 22\.19/);
  assert.doesNotThrow(() => requireHeadlessNodeVersion("22.19.0"));
  assert.doesNotThrow(() => requireHeadlessNodeVersion("24.0.0"));
});

const ok = { status: 0, signal: null };
const startup = [
  "QUIET_CHECK armed",
  "QA native home isolated",
  "QA Godot user data isolated",
  "QA offline Steam autoload active",
  "QA Steam offline",
];

test("a successful probe must reach its own completion marker inside the isolated game", () => {
  const log = [...startup, "OBS HP 19", "CHECK PASS"].join("\n");
  assert.doesNotThrow(() => checkResult(log, ok, "initial", false));
  for (const marker of [...startup, "CHECK PASS"]) {
    assert.throws(() =>
      checkResult(log.replace(marker, ""), ok, "initial", false),
    );
  }
  assert.throws(() =>
    checkResult(
      [...startup, "CHECK PASS first assertion"].join("\n"),
      ok,
      "initial",
      false,
    ),
  );
});

test("timeouts, fatal signals, failed checks and script errors override a pass marker", () => {
  const log = [...startup, "CHECK PASS"].join("\n");
  for (const error of [
    "CHECK FAIL wrong owner",
    "SCRIPT ERROR: Invalid call",
    "ERROR: Unknown resource.",
  ]) {
    assert.throws(() => checkResult(log + "\n" + error, ok, "initial", false));
  }
  for (const outcome of [
    { status: 1 },
    { status: null, signal: "SIGKILL" },
    { error: Error("ETIMEDOUT") },
  ]) {
    assert.throws(() => checkResult(log, outcome, "initial", false));
  }
});

test("fresh-profile diagnostics are initial only and renderer teardown must follow completion", () => {
  const reset = "ERROR: Failed to load a player profile. Resetting.";
  const teardown =
    "ERROR: 242 RID allocations of type 'PN13RendererDummy14TextureStorage12DummyTextureE' were leaked at exit.";
  const log = [...startup, reset, "CHECK PASS", teardown].join("\n");
  assert.doesNotThrow(() => checkResult(log, ok, "initial", false));
  assert.throws(() => checkResult(log, ok, "cold", false));
  assert.throws(() =>
    checkResult(
      [...startup, teardown, "CHECK PASS"].join("\n"),
      ok,
      "initial",
      false,
    ),
  );
});

test("initial and cold probes must report exactly one matching run ID", () => {
  const log = [...startup, "CHECK RUN fixture-42", "CHECK PASS"].join("\n");
  const saved = checkResult(log, ok, "initial", true);
  assert.equal(saved, "CHECK RUN fixture-42");
  assert.doesNotThrow(() => checkResult(log, ok, "cold", true, saved));
  for (const wrong of [
    log.replace("42", "99"),
    log.replace("CHECK RUN fixture-42", ""),
    log + "\nCHECK RUN fixture-42",
  ]) {
    assert.throws(() => checkResult(wrong, ok, "cold", true, saved));
  }
});

function fixture(t) {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "aota-headless-layout-")),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const game = join(root, "SteamLibrary", "游戏 folder");
  mkdirSync(game, { recursive: true });
  return { root, game, product: join(root, "隔离 data") };
}

test("product scratch honors the data root, separates runs, and rejects game and linked scratch directories", (t) => {
  const { game, product } = fixture(t);
  const envBefore = process.env.PI_DESKTOP_DATA_DIR;
  process.env.PI_DESKTOP_DATA_DIR = product;
  try {
    const run = newRunDirectory(game),
      other = newRunDirectory(game);
    assert.notEqual(run, other);
    assert.equal(
      dirname(run),
      join(product, "tmp", "headless", "aota-mod-repo"),
    );
  } finally {
    if (envBefore === undefined) delete process.env.PI_DESKTOP_DATA_DIR;
    else process.env.PI_DESKTOP_DATA_DIR = envBefore;
  }
  assert.throws(
    () => newRunDirectory(game, join(game, "bad")),
    /inside the game/,
  );
  assert.equal(existsSync(join(game, "bad")), false);
  const alias = join(product, "steam-link");
  symlinkSync(game, alias, "junction");
  assert.throws(
    () => newRunDirectory(game, join(alias, "nested")),
    /inside the game/,
  );
  assert.equal(existsSync(join(game, "nested")), false);
  const linked = join(product, "nested");
  mkdirSync(linked);
  symlinkSync(game, join(linked, "tmp"), "junction");
  assert.throws(
    () => newRunDirectory(game, linked),
    /regular temporary directory/,
  );
  assert.equal(existsSync(join(game, "headless")), false);
});

function macLaunchFixture(t) {
  const { root, game, product } = fixture(t);
  const repo = join(import.meta.dirname, "..");
  const config = JSON.parse(readFileSync(join(repo, "mod-repo.json"), "utf8"));
  const workspace = join(root, "workspace");
  const loaderDir = join(workspace, "vendor", "gdpatch");
  mkdirSync(loaderDir, { recursive: true });
  const loader = config.runtime.platforms.mac.loaderFile;
  writeFileSync(join(loaderDir, loader), readFileSync(join(repo, "vendor", "gdpatch", loader)));
  const helperDir = join(workspace, "vendor", "headless", "macos-arm64");
  mkdirSync(helperDir, { recursive: true });
  const helpers = {
    "quiet.dylib": Buffer.from("inert quiet library fixture"),
    "isolate.dylib": Buffer.from("inert isolate library fixture"),
  };
  const checksums = Object.fromEntries(Object.entries(helpers).map(([name, bytes]) => {
    writeFileSync(join(helperDir, name), bytes);
    return [name, createHash("sha256").update(bytes).digest("hex")];
  }));
  const checksumFile = join(helperDir, "checksums.json");
  writeFileSync(checksumFile, JSON.stringify(checksums));
  const run = newRunDirectory(game, product);
  const copy = join(run, "game");
  mkdirSync(join(copy, "astrals_game.app", "Contents", "Resources"), { recursive: true });
  return { config, workspace, run, copy, helperDir, helpers, checksumFile };
}

test("macOS stages the bundled libraries and requires colon-free launch paths", (t) => {
  const { config, workspace, run, copy, helpers } = macLaunchFixture(t);
  const prepare = () => prepareLaunch(run, copy, config, workspace, "mac");
  if (run.includes(":")) {
    assert.throws(
      prepare,
      /The macOS loader cannot use a colon in the test directory path/,
    );
  } else {
    const launch = prepare();
    const loaderPath = config.runtime.platforms.mac.loaderPath;
    const paths = [join(run, "quiet.dylib"), join(run, "isolate.dylib"), join(copy, loaderPath)];
    assert.equal(launch.env.AOTA_LIBRARIES, paths.join(":"));
    assert.equal(launch.env.CFFIXED_USER_HOME, join(run, "profile"));
    assert.equal(launch.env.AOTA_HEADLESS_ROOT, dirname(run));
  }
  for (const [name, bytes] of Object.entries(helpers)) {
    assert.deepEqual(readFileSync(join(run, name)), bytes);
  }
});

for (const [description, damage, message] of [
  ["missing library", ({ helperDir }) => rmSync(join(helperDir, "isolate.dylib")), /Missing bundled macOS headless library: isolate\.dylib/],
  ["changed library", ({ helperDir }) => writeFileSync(join(helperDir, "isolate.dylib"), "different bytes"), /checksum mismatch: isolate\.dylib/],
  ["missing checksum", ({ checksumFile }) => writeFileSync(checksumFile, "{}"), /Invalid bundled macOS headless library checksums/],
  ["missing checksum file", ({ checksumFile }) => rmSync(checksumFile), /Invalid bundled macOS headless library checksums/],
]) {
  test(`macOS refuses to stage a ${description}`, (t) => {
    const f = macLaunchFixture(t);
    damage(f);
    assert.throws(() => prepareLaunch(f.run, f.copy, f.config, f.workspace, "mac"), message);
    assert.equal(existsSync(join(f.run, "quiet.dylib")), false);
    assert.equal(existsSync(join(f.run, "isolate.dylib")), false);
  });
}

test("the published macOS helper binaries match their checksum manifest", () => {
  const directory = join(import.meta.dirname, "../vendor/headless/macos-arm64");
  const checksums = JSON.parse(readFileSync(join(directory, "checksums.json"), "utf8"));
  for (const name of ["quiet.dylib", "isolate.dylib"]) {
    const binary = readFileSync(join(directory, name));
    assert.equal(binary.readUInt32LE(0), 0xfeedfacf);
    assert.equal(binary.readUInt32LE(4), 0x0100000c);
    assert.equal(createHash("sha256").update(binary).digest("hex"), checksums[name]);
  }
});

test("Windows stages a verified loader and private profile without the macOS libraries", (t) => {
  const { root, game, product } = fixture(t);
  const repo = join(import.meta.dirname, "..");
  const cfg = JSON.parse(readFileSync(join(repo, "mod-repo.json"), "utf8"));
  const workspace = join(root, "workspace");
  const vendor = join(workspace, "vendor", "gdpatch");
  const loader = cfg.runtime.platforms.windows.loaderFile;
  mkdirSync(vendor, { recursive: true });
  writeFileSync(join(vendor, loader), readFileSync(join(repo, "vendor", "gdpatch", loader)));
  mkdirSync(join(game, "GDPatch", "mods", "foreign"), { recursive: true });
  mkdirSync(join(game, "bin"));
  for (const file of [
    "astrals_game.exe",
    "astrals_game.pck",
    "bin/dependency.dll",
    "WinMM.DLL",
    "Override.CFG",
    "GDPatch/mods/foreign/mod.gd",
  ]) {
    writeFileSync(join(game, file), "original");
  }
  const run = newRunDirectory(game, product),
    copy = join(run, "game");
  copyTestGame(game, copy, "windows");
  for (const file of [
    "astrals_game.exe",
    "astrals_game.pck",
    "bin/dependency.dll",
  ])
    assert.equal(readFileSync(join(copy, file), "utf8"), "original");
  for (const file of ["GDPatch", "WinMM.DLL", "Override.CFG"])
    assert.equal(existsSync(join(copy, file)), false);
  const launch = prepareLaunch(run, copy, cfg, workspace, "windows");
  assert.equal(launch.command, join(copy, "astrals_game.exe"));
  assert.deepEqual(launch.args, []);
  assert.equal(launch.env.USERPROFILE, join(run, "profile"));
  assert.equal(launch.env.APPDATA, join(run, "profile", "AppData", "Roaming"));
  assert.equal(
    launch.env.LOCALAPPDATA,
    join(run, "profile", "AppData", "Local"),
  );
  assert.equal(launch.env.TMP, launch.env.TEMP);
  assert.ok(existsSync(join(launch.env.APPDATA, "isolated-data")));
  assert.deepEqual(
    readFileSync(join(copy, "winmm.dll")),
    readFileSync(join(workspace, "vendor/gdpatch/gdpatch_loader.dll")),
  );
  assert.equal(readFileSync(join(game, "WinMM.DLL"), "utf8"), "original");
  assert.equal(readFileSync(join(game, "Override.CFG"), "utf8"), "original");
  const settings = readFileSync(join(copy, "override.cfg"), "utf8");
  assert.match(settings, /initialization\/initialize_on_startup=false/);
  assert.match(settings, /SteamInit="\*[^"]+offline-steam\.gd"/);
  assert.match(settings, /ModAcceptance="\*[^"]+bootstrap\.gd"/);
  assert.equal(settings.includes("\\"), false);
});

test("Windows must see a valid process list, no running Steam, an offline autoload and an isolated Godot profile", () => {
  const csv =
    '"System","4","Services","0","100 K"\r\n"node.exe","23","Console","1","101 K"\r\n';
  assert.doesNotThrow(() => checkSteamProcesses(csv));
  assert.throws(
    () => checkSteamProcesses(csv + '"Steam.EXE","54","Console","1","10 K"'),
    /Exit the Steam/,
  );
  assert.throws(() => checkSteamProcesses("Access denied"), /Could not verify/);
  const markers = [
    "QA offline Steam autoload active",
    "QA Steam offline",
    "QA Godot user data isolated",
    "CHECK PASS",
  ];
  assert.doesNotThrow(() =>
    checkResult(
      markers.join("\r\n"),
      ok,
      "initial",
      false,
      undefined,
      "windows",
    ),
  );
  for (const marker of markers) {
    assert.throws(
      () =>
        checkResult(
          markers.filter((m) => m !== marker).join("\r\n"),
          ok,
          "initial",
          false,
          undefined,
          "windows",
        ),
      /Missing marker/,
    );
  }
});

test("Windows checks engine markers and diagnostics from both output streams", () => {
  const engine = [
    "QA offline Steam autoload active",
    "QA Steam offline",
    "QA Godot user data isolated",
    "CHECK PASS",
  ].join("\n");
  const teardown =
    "ERROR: 242 RID allocations of type 'PN13RendererDummy14TextureStorage12DummyTextureE' were leaked at exit.";
  const verify = (consoleText) =>
    checkResult(
      engine,
      ok,
      "initial",
      false,
      undefined,
      "windows",
      consoleText,
    );
  assert.doesNotThrow(() => verify(teardown));
  assert.throws(() => verify("CHECK FAIL console-only error"), /console-only/);
  assert.throws(() => verify("ERROR: Missing resource"), /Missing resource/);
  assert.throws(() => verify(teardown + "\nCHECK PASS"), /leaked at exit/);
});

const next =
  "NEXT: Fix the reported script errors and rerun the headless test.";
function parseError(reason, location) {
  return (
    "SCRIPT ERROR: Parse Error: " +
    reason +
    (location ? "\r\n          at: GDScript::reload (" + location + ")" : "")
  );
}

function failure(text, secondary = "", outcome = ok) {
  let message;
  assert.throws(
    () =>
      checkResult(
        text,
        outcome,
        "initial",
        false,
        undefined,
        "windows",
        secondary,
        {
          roots: ["C:/My Mod", "C:/game/mods/demo"],
          logs: ["engine.log", "console.log"],
        },
      ),
    (error) => {
      message = error.message;
      return true;
    },
  );
  return message;
}

test("parse errors precede probe failures and merge both streams in order", () => {
  const first = parseError("Expected ':'", "C:\\My Mod\\check.gd:58");
  const main = "CHECK FAIL probe did not load\n\x1b[31m" + first + "\x1b[0m";
  const second = parseError("Unknown variable", "C:/My Mod/check.gd:58");
  assert.equal(
    failure(main, [first, second, second].join("\n")),
    "GDScript parsing failed with 2 errors in 1 file.\n\ncheck.gd:58: Expected ':'\ncheck.gd:58: Unknown variable\n\n" +
      next,
  );
  assert.equal(
    failure("CHECK FAIL probe did not load", first),
    "GDScript parsing failed with 1 error in 1 file.\n\ncheck.gd:58: Expected ':'\n\n" +
      next,
  );
  assert.equal(failure(main, "", { error: Error("ETIMEDOUT") }), "ETIMEDOUT");
  assert.equal(
    failure("SCRIPT ERROR: Invalid call"),
    "SCRIPT ERROR: Invalid call",
  );
});

test("parse errors distinguish same basenames and retain resource paths", () => {
  const paths = ["C:/My Mod/a/x.gd", "C:/game/mods/demo/b/x.gd", "res://x.gd"];
  assert.equal(
    failure(paths.map((p) => parseError("Bad token", p + ":7")).join("\n")),
    "GDScript parsing failed with 3 errors in 3 files.\n\na/x.gd:7: Bad token\nb/x.gd:7: Bad token\nres://x.gd:7: Bad token\n\n" +
      next,
  );
  assert.equal(
    failure(parseError("oops") + "\n" + parseError("bad", "res://a.gd:4")),
    "GDScript parsing failed with 2 errors.\n\nUnknown location: oops\nres://a.gd:4: bad\n\n" +
      next,
  );
});

test("parse summaries bound distinct rows and preserve log references", () => {
  const rows = Array.from({ length: 46 }, (_, i) =>
    parseError("bad", "/x.gd:" + i),
  );
  const result = failure(rows.slice(0, 30).join("\n"), rows.join("\n"));
  assert.equal(result.split("x.gd:").length - 1, 30);
  assert.ok(
    result.endsWith(
      "NOTE: Showing 30 of 46 errors. See the full log for the remaining errors.\nLog: engine.log\nLog: console.log\n" +
        next,
    ),
  );
  assert.doesNotMatch(failure(rows.slice(0, 30).join("\n")), /NOTE:/);
});

test("parse summaries clip by Unicode character and budget UTF-8 including the CLI prefix", () => {
  const long = "😀".repeat(500);
  const result = failure(
    Array.from({ length: 20 }, (_, i) =>
      parseError(long + "x", "/x.gd:" + i),
    ).join("\n"),
  );
  assert.ok(result.includes(long + " [message clipped]"));
  assert.ok(Buffer.byteLength("FAIL: " + result + "\n") <= 16384);
  assert.match(result, /NOTE: Showing [1-9] of 20 errors/);
  assert.ok(result.endsWith("Log: engine.log\n" + next));
});

test("nine errors in a single probe show every reason with its original line", () => {
  const numbers = [58, 60, 61, 62, 67, 69, 70, 80, 81];
  const errors = numbers.map((n) =>
    parseError("Missing token " + n, "/tmp/test/check.gd:" + n),
  );
  const rows = numbers.map((n) => "check.gd:" + n + ": Missing token " + n);
  assert.equal(
    failure(errors.join("\n")),
    [
      "GDScript parsing failed with 9 errors in 1 file.",
      "",
      ...rows,
      "",
      next,
    ].join("\n"),
  );
});

test("matching relative names keep both absolute paths", () => {
  const files = ["C:/My Mod/x.gd", "C:/game/mods/demo/x.gd"];
  const result = failure(
    files.map((file) => parseError("bad", file + ":7")).join("\n"),
  );
  for (const file of files) assert.ok(result.includes(file + ":7: bad"));
});

test("dependencies resolve by active GDPatch ID, including renamed directories", async t => {
  const { resolveDependency } = await import("../tools/headless-test/run.mjs");
  const mods = realpathSync(mkdtempSync(join(tmpdir(), "deps-")));
  t.after(() => rmSync(mods, { recursive: true, force: true }));
  const add = (name, id) => {
    const path = join(mods, name);
    mkdirSync(path);
    writeFileSync(join(path, "gdpatch_mod.toml"), 'id="' + id + '"');
    return path;
  };
  add("wanted", "another");
  const dir = add("example_pimod1", "wanted");
  assert.equal(resolveDependency(mods, "wanted"), dir);
  const extra = add("third", "wanted");
  assert.throws(() => resolveDependency(mods, "wanted"), /Multiple active.*\nNEXT:/);
  writeFileSync(join(extra, "gdpatch_disabled"), "");
  assert.equal(resolveDependency(mods, "wanted"), dir);
  writeFileSync(join(dir, "gdpatch_disabled"), "");
  assert.throws(() => resolveDependency(mods, "wanted"), /No active.*\nNEXT:/);
});
