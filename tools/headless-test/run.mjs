// Run from the workspace root with Node.js 22.19 or later.
import { spawnSync } from "node:child_process";
import {
  closeSync,
  constants,
  unlinkSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { inspectArtifacts } from "../../.pi/lib/mod-artifacts.ts";
import {
  activeModPaths,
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

import {
  copyTestGame,
  newRunDirectory,
  prepareLaunch,
  requireWindowsSteamClosed,
} from "./platform.mjs";
const offline = new Set([
  'ERROR: Condition "ret != noErr" is true. Returning: ""',
  "ERROR: [STEAM] Input not found when calling: inputInit",
  "ERROR: [STEAM] Input not found when calling: enableDeviceCallbacks",
]);
const freshProfile = new Set([
  "ERROR: Failed to load player history. Resetting.",
  "ERROR: Failed to load a player profile. Resetting.",
]);

const parseErrorPrefix = "SCRIPT ERROR: Parse Error: ";
const reasonLimit = 500;

function checkParseErrors(streams, { roots = [], logs = [] }) {
  const errors = new Map();
  const files = new Set();
  const sources = new Set();
  let incomplete = false;
  for (const [source, lines] of streams.entries()) {
    for (const [i, line] of lines.entries()) {
      if (!line.startsWith(parseErrorPrefix)) continue;
      const reason = line.slice(parseErrorPrefix.length);
      if (!reason) continue;
      sources.add(source);
      const location = /^\s*at: GDScript::reload \((.+\.gd):(\d+)\)\s*$/.exec(
        lines[i + 1] ?? "",
      );
      const file = location?.[1].replaceAll("\\", "/");
      const number = location?.[2];
      if (file) files.add(file);
      else incomplete = true;
      errors.set(JSON.stringify([file, number, reason]), {
        file,
        number,
        reason,
      });
    }
  }
  const count = errors.size;
  if (!count) return;

  const prefixes = roots.map((root) => root.replaceAll("\\", "/") + "/");
  const names = new Map();
  for (const file of files) {
    const prefix = prefixes.find((root) => file.startsWith(root));
    const name =
      files.size === 1 && !file.startsWith("res://")
        ? file.split("/").at(-1)
        : prefix
          ? file.slice(prefix.length)
          : file;
    names.set(file, name);
  }
  // Distinct source and staged paths can have the same relative name.
  if (new Set(names.values()).size !== files.size) names.clear();

  const fileCount = incomplete
    ? ""
    : " in " + files.size + (files.size === 1 ? " file" : " files");
  const title =
    "GDScript parsing failed with " +
    count +
    (count === 1 ? " error" : " errors") +
    fileCount +
    ".";
  const rows = [];
  for (const { file, number, reason } of errors.values()) {
    if (rows.length === 30) break;
    const label = file
      ? (names.get(file) ?? file) + ":" + number
      : "Unknown location";
    // Each Unicode code point occupies at most two UTF-16 code units.
    const chars = Array.from(reason.slice(0, 2 * (reasonLimit + 1)));
    const message =
      chars.length > reasonLimit
        ? chars.slice(0, reasonLimit).join("") + " [message clipped]"
        : reason;
    rows.push(label + ": " + message);
  }
  const next =
    "NEXT: Fix the reported script errors and rerun the headless test.";
  const paths = [...sources].map((index) => logs[index]).filter(Boolean);
  for (;;) {
    const summary = [title, "", ...rows, ""];
    if (rows.length < count) {
      summary.push(
        "NOTE: Showing " +
          rows.length +
          " of " +
          count +
          " errors. See the full log for the remaining errors.",
        ...paths.map((path) => "Log: " + path),
      );
    }
    summary.push(next);
    const result = summary.join("\n");
    if (Buffer.byteLength("FAIL: " + result + "\n") <= 16 * 1024)
      throw Error(result);
    if (rows.length) rows.pop();
    else paths.pop();
  }
}

function checkDiagnostics(lines, phase) {
  const failure = lines.find((line) =>
    /^(CHECK FAIL|SCRIPT ERROR:|NATIVE_FAIL)/.test(line),
  );
  if (failure) throw Error(failure);
  const completion = lines.indexOf("CHECK PASS");
  for (const [index, line] of lines.entries()) {
    if (!line.startsWith("ERROR:") || offline.has(line)) continue;
    if (
      phase === "initial" &&
      (completion < 0 || index < completion) &&
      freshProfile.has(line)
    )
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
}

export function checkResult(
  text,
  outcome,
  phase,
  checkSave,
  savedId,
  platform = "mac",
  secondaryText = "",
  context = {},
) {
  if (outcome.error) throw outcome.error;
  const streams = [text, secondaryText].map((value) =>
    value.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/),
  );
  checkParseErrors(streams, context);
  for (const stream of streams) checkDiagnostics(stream, phase);
  const [lines] = streams;
  if (outcome.signal || outcome.status !== 0)
    throw Error("Game exited with " + (outcome.signal || outcome.status));
  for (const marker of [
    ...(platform === "mac"
      ? ["QUIET_CHECK armed", "QA native home isolated"]
      : []),
    "QA offline Steam autoload active",
    "QA Steam offline",
    "QA Godot user data isolated",
    "CHECK PASS",
  ]) {
    if (!lines.includes(marker)) throw Error("Missing marker: " + marker);
  }

  if (!checkSave) return;
  const ids = lines.filter((line) => line.startsWith("CHECK RUN "));
  if (ids.length !== 1 || !/^CHECK RUN \S+$/.test(ids[0]))
    throw Error("Expected one CHECK RUN <run_id> marker.");
  if (phase === "cold" && ids[0] !== savedId)
    throw Error("The cold process restored a different run.");
  return ids[0];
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
    relative(path, realpathSync(path)) !== "" ||
    !relativeWithin(join(mod, ".preview"), path)
  )
    throw Error(
      "Expected a regular .gd probe under the mod directory's .preview/.",
    );
  return path;
}

export function resolveDependency(mods, id) {
  assertModId(id);
  const matches = activeModPaths(mods, id);
  if (!matches.length)
    throw Error(`No active GDPatch mod has ID "${id}".\nNEXT: Check that the dependency is installed and enabled.`);
  if (matches.length > 1)
    throw Error(`Multiple active GDPatch mods use ID "${id}".\nNEXT: Resolve the duplicate mod IDs before running the test.`);
  const [installed] = matches;
  if (relative(installed, realpathSync(installed)) !== "")
    throw Error("Expected an active dependency: " + id);
  return installed;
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
    if (relative(from, realpathSync(from)) !== "")
      throw Error("Symbolic link in mod artifacts: " + file);
    const to = join(dest, file);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to, constants.COPYFILE_EXCL);
  }
  return id;
}

export function requireHeadlessNodeVersion(version = process.versions.node) {
  const [major, minor] = version.split(".").map(Number);
  if (!(major > 22 || (major === 22 && minor >= 19))) {
    throw Error("Headless tests require Node.js 22.19 or later.");
  }
}

function run() {
  requireHeadlessNodeVersion();
  const { values } = parseArgs({
    options: {
      "mod-dir": { type: "string" },
      probe: { type: "string" },
      "cold-probe": { type: "string" },
      "cold-runs": { type: "string" },
      "with-mod": { type: "string", multiple: true, default: [] },
    },
  });
  const platform = process.platform === "win32" ? "windows" : "mac";
  if (
    platform !== "windows" &&
    (process.platform !== "darwin" || process.arch !== "arm64")
  )
    throw Error("Headless execution supports Apple Silicon macOS and Windows.");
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
  const recorded = checkGameDir(readState(workspace).gameDir, config, platform);
  if (!recorded.ok)
    throw Error("Record a valid game directory with try_set_game_dir first.");
  const source = realpathSync(recorded.path);
  if (platform === "windows") requireWindowsSteamClosed();
  const outputBase = join(mod, ".preview/headless-runs");
  if (
    pathStat(outputBase) &&
    relative(outputBase, realpathSync(outputBase)) !== ""
  )
    throw Error("Linked test output directory.");
  mkdirSync(outputBase, { recursive: true });
  const output = mkdtempSync(join(outputBase, "run-"));
  const temp = newRunDirectory(source);
  console.log("Test directory: " + temp);
  console.log("Evidence: " + output);
  try {
    const game = join(temp, "game");
    copyTestGame(source, game, platform);
    const modsPath = config.modInstall.path[platform];
    const mods = join(game, modsPath);
    mkdirSync(mods, { recursive: true });
    for (const dep of values["with-mod"]) {
      stage(resolveDependency(join(source, modsPath), dep), mods, dep);
    }
    const id = stage(mod, mods);
    console.log("Test mods: " + [...values["with-mod"], id].join(", "));
    const launch = prepareLaunch(temp, game, config, workspace, platform);
    const loaderLog = join(dirname(mods), "output.log");
    let savedId;
    for (let i = 0; i < 1 + (cold ? repeats : 0); i++) {
      const phase = i ? "cold" : "initial",
        log = join(output, i + "-" + phase + ".log");
      if (platform === "windows") requireWindowsSteamClosed();
      if (existsSync(loaderLog)) unlinkSync(loaderLog);
      const engineLog = join(output, i + "-" + phase + ".engine.log");
      const fd = openSync(log, "wx");
      let outcome;
      try {
        outcome = spawnSync(
          launch.command,
          [
            ...launch.args,
            "--headless",
            "--disable-crash-handler",
            "--log-file",
            engineLog,
          ],
          {
            cwd: game,
            windowsHide: true,
            stdio: ["ignore", fd, fd],
            timeout: 45000,
            killSignal: "SIGKILL",
            env: {
              ...launch.env,
              AOTA_TEST_PHASE: phase,
              AOTA_TEST_PROBE: (i ? cold : probe).replaceAll("\\", "/"),
            },
          },
        );
      } finally {
        closeSync(fd);
      }
      const snapshot = join(output, i + "-" + phase + ".loader.log");
      if (existsSync(loaderLog)) copyFileSync(loaderLog, snapshot);
      // GUI exports may omit redirected stdout. Preserve ordering in the engine log.
      const canonical =
        platform === "windows" && existsSync(engineLog) ? engineLog : log;
      console.log("Log: " + canonical);
      const text = readFileSync(canonical, "utf8");
      const secondaryText = canonical !== log ? readFileSync(log, "utf8") : "";
      if (secondaryText.includes(parseErrorPrefix)) console.log("Log: " + log);
      for (const line of text
        .split(/\r?\n/)
        .filter((line) => /^(OBS |CHECK (RUN|PASS|FAIL))/.test(line)))
        console.log(line);
      const runId = checkResult(
        text,
        outcome,
        phase,
        Boolean(cold),
        savedId,
        platform,
        secondaryText,
        { roots: [mod, join(mods, id)], logs: [canonical, log] },
      );
      if (!existsSync(snapshot)) throw Error("Missing GDPatch startup log.");
      const count = /Mods loaded! count=(\d+)/.exec(
        readFileSync(snapshot, "utf8"),
      )?.[1];
      if (Number(count) !== values["with-mod"].length + 1)
        throw Error("Unexpected GDPatch mod count. See " + snapshot);
      if (!i) savedId = runId;
    }
    console.log("PASS: Headless assertions completed.");
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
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
