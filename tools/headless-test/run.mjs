// Run from the workspace root with Node 22.18+.
import { spawnSync } from "node:child_process";
import {
  closeSync,
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { inspectArtifacts } from "../../.pi/lib/mod-artifacts.ts";
import {
  assertModId,
  pathStat,
  relativeWithin,
  resolveModDir,
} from "../../.pi/lib/mod-identity.ts";
import {
  checkGameDir,
  readModRepoConfig,
  readState,
} from "../../.pi/lib/game-paths.ts";

const here = import.meta.dirname;
const offline = new Set([
  'ERROR: Condition "ret != noErr" is true. Returning: ""',
  "ERROR: [STEAM] Input not found when calling: inputInit",
  "ERROR: [STEAM] Input not found when calling: enableDeviceCallbacks",
]);
const freshProfile = new Set([
  "ERROR: Failed to load player history. Resetting.",
  "ERROR: Failed to load a player profile. Resetting.",
]);

export function checkResult(text, outcome, phase, checkSave, savedId) {
  if (outcome.error) throw outcome.error;
  const lines = text.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/);
  const failure = lines.find((line) =>
    /^(CHECK FAIL|SCRIPT ERROR:|NATIVE_FAIL)/.test(line),
  );
  if (failure) throw Error(failure);
  if (outcome.signal || outcome.status !== 0)
    throw Error("Game exited with " + (outcome.signal || outcome.status));
  for (const marker of [
    "QUIET_CHECK armed",
    "QA native home isolated",
    "QA Godot user data isolated",
    "CHECK PASS",
  ]) {
    if (!lines.includes(marker)) throw Error("Missing marker: " + marker);
  }
  const completion = lines.indexOf("CHECK PASS");
  for (const [index, line] of lines.entries()) {
    if (!line.startsWith("ERROR:") || offline.has(line)) continue;
    if (phase === "initial" && index < completion && freshProfile.has(line))
      continue;
    // Godot reports live engine objects during headless teardown. Preserve them in the log.
    if (
      index > completion &&
      (/^ERROR: \d+ resources still in use at exit \(run with --verbose for details\)\.$/.test(
        line,
      ) ||
        /^ERROR: \d+ RID allocations of type 'P?N\d+RendererDummy\w+' were leaked at exit\.$/.test(
          line,
        ))
    )
      continue;
    throw Error(line);
  }
  if (!checkSave) return;
  const ids = lines.filter((line) => line.startsWith("CHECK RUN "));
  if (ids.length !== 1 || !/^CHECK RUN \S+$/.test(ids[0]))
    throw Error("Expected one CHECK RUN <run_id> marker.");
  if (phase === "cold" && ids[0] !== savedId)
    throw Error("The cold process restored a different run.");
  return ids[0];
}

function runCommand(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 60000 });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error(result.stderr?.trim() || command + " failed.");
}

function probePath(mod, value) {
  if (!value)
    throw Error(
      "Supply --probe with a GDScript path under the mod directory's .preview/.",
    );
  const path = resolve(value);
  if (
    !path.endsWith(".gd") ||
    !pathStat(path)?.isFile() ||
    realpathSync(path) !== path ||
    !relativeWithin(join(mod, ".preview"), path)
  )
    throw Error(
      "Expected a regular .gd probe under the mod directory's .preview/.",
    );
  return path;
}

function stage(source, mods, expectedId) {
  const artifact = inspectArtifacts(source);
  if (!artifact.ok) throw Error(artifact.reason);
  const id = artifact.identity.id;
  if (expectedId && id !== expectedId)
    throw Error("Installed dependency ID mismatch: " + expectedId);
  const dest = join(mods, id);
  mkdirSync(dest);
  for (const file of artifact.files) {
    const from = join(source, file);
    if (realpathSync(from) !== from)
      throw Error("Symbolic link in mod artifacts: " + file);
    const to = join(dest, file);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to, constants.COPYFILE_EXCL);
  }
  return id;
}

function copyGame(source, game) {
  const app = "astrals_game.app";
  const original = join(source, app);
  const omit = new Set([
    "Contents/MacOS/GDPatch",
    "Contents/Resources/override.cfg",
  ]);
  cpSync(original, join(game, app), {
    recursive: true,
    dereference: true,
    mode: constants.COPYFILE_FICLONE,
    filter(path) {
      if (relativeWithin(original, realpathSync(path)) === null)
        throw Error("App link leaves the game copy: " + path);
      return !omit.has(relativeWithin(original, path));
    },
  });
  const init = "_steam/steam_init.txt";
  if (existsSync(join(source, init))) {
    mkdirSync(join(game, "_steam"));
    copyFileSync(join(source, init), join(game, init));
  }
}

function run() {
  const { values } = parseArgs({
    options: {
      "mod-dir": { type: "string" },
      probe: { type: "string" },
      "cold-probe": { type: "string" },
      "cold-runs": { type: "string" },
      "with-mod": { type: "string", multiple: true, default: [] },
    },
  });
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw Error(
      "Isolated headless execution currently requires Apple Silicon macOS.",
    );
  const workspace = realpathSync(process.cwd());
  const mod = resolveModDir(workspace, values["mod-dir"], true);
  const probe = probePath(mod, values.probe);
  const cold = values["cold-probe"]
    ? probePath(mod, values["cold-probe"])
    : null;
  const repeats = Number(values["cold-runs"] ?? 1);
  if (
    !Number.isSafeInteger(repeats) ||
    repeats < 1 ||
    (!cold && values["cold-runs"])
  )
    throw Error("Use a positive --cold-runs count with --cold-probe.");
  const config = readModRepoConfig(workspace);
  const recorded = checkGameDir(readState(workspace).gameDir, config, "mac");
  if (!recorded.ok)
    throw Error("Record a valid game directory with try_set_game_dir first.");
  const source = realpathSync(recorded.path);
  const loader = join(workspace, "vendor/gdpatch/libgdpatch_loader.dylib");
  const outputBase = join(mod, ".preview/headless-runs");
  if (pathStat(outputBase) && realpathSync(outputBase) !== outputBase)
    throw Error("Linked test output directory.");
  mkdirSync(outputBase, { recursive: true });
  const output = mkdtempSync(join(outputBase, "run-"));
  const temp = mkdtempSync("/private/tmp/aota-headless-");
  console.log("Evidence: " + output);
  try {
    const game = join(temp, "game"),
      home = join(temp, "home");
    mkdirSync(game);
    mkdirSync(join(home, "Library/Application Support"), { recursive: true });
    mkdirSync(join(home, "tmp"));
    copyGame(source, game);
    const contents = join(game, "astrals_game.app/Contents");
    const runtime = "astrals_game.app/Contents/MacOS/GDPatch";
    const mods = join(game, runtime, "mods");
    mkdirSync(mods, { recursive: true });
    for (const dep of values["with-mod"]) {
      assertModId(dep);
      const installed = join(source, runtime, "mods", dep);
      if (
        realpathSync(installed) !== installed ||
        existsSync(join(installed, "gdpatch_disabled"))
      )
        throw Error("Expected an active dependency: " + dep);
      stage(installed, mods, dep);
    }
    const id = stage(mod, mods);
    console.log("Test mods: " + [...values["with-mod"], id].join(", "));
    const guard = join(temp, "quiet.dylib"),
      isolate = join(temp, "isolate.dylib");
    runCommand("/usr/bin/clang", [
      "-O2",
      "-dynamiclib",
      join(here, "../../scripts/acceptance/quiet_crash.c"),
      "-o",
      guard,
    ]);
    runCommand("/usr/bin/clang", [
      "-O2",
      "-dynamiclib",
      "-framework",
      "Foundation",
      join(here, "isolate.m"),
      "-o",
      isolate,
    ]);
    const bootstrap = join(temp, "bootstrap.gd");
    copyFileSync(join(here, "bootstrap.gd"), bootstrap);
    writeFileSync(
      join(contents, "Resources/override.cfg"),
      '[application]\nconfig/use_custom_user_dir=true\nconfig/custom_user_dir_name="isolated-data"\n[autoload]\nModAcceptance="*' +
        bootstrap +
        '"\n',
      { flag: "wx" },
    );
    const installedLoader = join(game, runtime, "libgdpatch_loader.dylib");
    copyFileSync(loader, installedLoader);
    let savedId;
    for (let i = 0; i < 1 + (cold ? repeats : 0); i++) {
      const phase = i ? "cold" : "initial",
        log = join(output, i + "-" + phase + ".log");
      const fd = openSync(log, "wx");
      let outcome;
      try {
        outcome = spawnSync(
          "/bin/sh",
          [
            "-c",
            'ulimit -Sn 16384 || exit 125; export DYLD_INSERT_LIBRARIES="$AOTA_LIBRARIES"; exec "$@"',
            "aota",
            join(contents, "MacOS/Attack of the Astrals"),
            "--headless",
            "--disable-crash-handler",
            "--log-file",
            join(temp, "engine-" + i + ".log"),
          ],
          {
            cwd: game,
            stdio: ["ignore", fd, fd],
            timeout: 45000,
            killSignal: "SIGKILL",
            env: {
              PATH: "/usr/bin:/bin",
              HOME: home,
              CFFIXED_USER_HOME: home,
              TMPDIR: join(home, "tmp"),
              LC_ALL: "en_US.UTF-8",
              AOTA_TEST_HOME: home,
              AOTA_TEST_PHASE: phase,
              AOTA_TEST_PROBE: i ? cold : probe,
              AOTA_LIBRARIES: [guard, isolate, installedLoader].join(":"),
            },
          },
        );
      } finally {
        closeSync(fd);
      }
      const text = readFileSync(log, "utf8");
      console.log("Log: " + log);
      for (const line of text
        .split(/\r?\n/)
        .filter((line) => /^(OBS |CHECK (RUN|PASS|FAIL))/.test(line)))
        console.log(line);
      const runId = checkResult(text, outcome, phase, Boolean(cold), savedId);
      if (!i) savedId = runId;
    }
    console.log("PASS: Headless assertions completed.");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    run();
  } catch (error) {
    console.error("FAIL: " + error.message);
    process.exitCode = 1;
  }
}
