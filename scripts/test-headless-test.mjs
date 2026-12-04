import assert from "node:assert/strict";
import test from "node:test";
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
import { checkResult } from "../tools/headless-test/run.mjs";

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

test("Windows stages a stand-alone executable, nested assets, verified loader and private profile", (t) => {
  const { game, product } = fixture(t);
  const workspace = join(import.meta.dirname, "..");
  const cfg = JSON.parse(
    readFileSync(join(workspace, "mod-repo.json"), "utf8"),
  );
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
