import { createHash } from "node:crypto";
import {
  constants, chmodSync, copyFileSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, realpathSync, renameSync, rmdirSync, rmSync, type Stats,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { checkGameDir, platformKey, readModRepoConfig, readState } from "./game-paths";
import { checkSteamLaunchOption, configureMissingSteamOption, launcherOption } from "./runtime-steam";

interface PlatformRuntime {
  loaderFile: string;
  loaderPath: string;
  sha256: string;
  launcherPath?: string;
}

interface RuntimeConfig {
  version: string;
  vendorDir: string;
  platforms: Partial<Record<"mac" | "windows", PlatformRuntime>>;
}

// These two files are the launcher tested with Steam and the 16,384-file limit.
const launcherFiles = [
  { path: "Contents/Info.plist", sha256: "79bc360cf6954256e26daa58795d8842ddbee9f9b7a6beed62ccc269613d7003" },
  { path: "Contents/MacOS/start-astrals", sha256: "1bb914504ffa03315327a63ac8c003616e432ed101ec682ebe12083537cb9592", executable: true },
];

interface Layout {
  version: string;
  appId: string;
  game: string;
  workspace: string;
  bundledLoader: string;
  bundledLauncher?: string;
  loader: string;
  loaderDigest: string;
  launcher?: string;
  option?: string;
  mods: string;
  disabled: string;
}

interface Issue {
  path: string;
  kind: "missing" | "mismatch";
  reason: string;
}

type FileState = { stat: Stats } | Issue;
type RequiredItem = "loader" | "launcher" | "mods" | "disabled";
type Inspection = Partial<Record<RequiredItem, Issue>>;

function scopedPath(root: string, name: string): string {
  if (typeof name !== "string" || name.split("/").some((part) => !part || part === "." || part === ".." || /[:\\\x00-\x1f]/.test(part))) {
    throw new Error("INVALID_RUNTIME_CONFIG: expected a relative path in mod-repo.json.");
  }
  return join(root, name);
}

// lstat each owned component before reading or writing. The Steam library
// itself may be linked, so callers first resolve the recorded game directory.
function scopedStat(root: string, path: string): FileState {
  const parts = relative(root, path).split(sep);
  let current = root;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    let stat: Stats;
    try {
      stat = lstatSync(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { path, kind: "missing", reason: "is missing" };
      }
      return { path, kind: "mismatch", reason: `could not be checked at ${current}` };
    }
    if (stat.isSymbolicLink()) {
      return { path, kind: "mismatch", reason: `uses a symbolic link at ${current}` };
    }
    if (index === parts.length - 1) return { stat };
    if (!stat.isDirectory()) {
      return { path, kind: "mismatch", reason: `has a parent that is not a directory at ${current}` };
    }
  }
  throw new Error("INVALID_RUNTIME_CONFIG: expected a path within the runtime directory.");
}

function directoryIssue(root: string, path: string): Issue | undefined {
  const state = scopedStat(root, path);
  if (!("stat" in state)) return state;
  if (!state.stat.isDirectory()) return { path, kind: "mismatch", reason: "is not a directory" };
}

function fileIssue(root: string, path: string, expected: string, executable = false): Issue | undefined {
  const state = scopedStat(root, path);
  if (!("stat" in state)) return state;
  if (!state.stat.isFile()) return { path, kind: "mismatch", reason: "is not a regular file" };
  if (executable && !(state.stat.mode & 0o111)) return { path, kind: "mismatch", reason: "is not executable" };
  try {
    if (createHash("sha256").update(readFileSync(path)).digest("hex") === expected) return;
    return { path, kind: "mismatch", reason: "has a SHA-256 mismatch" };
  } catch {
    return { path, kind: "mismatch", reason: "could not be read" };
  }
}

function launcherIssue(root: string, path: string, executable = true): Issue | undefined {
  const directory = directoryIssue(root, path);
  if (directory) return directory;
  for (const file of launcherFiles) {
    const issue = fileIssue(root, join(path, file.path), file.sha256, executable && file.executable);
    if (issue) {
      // An existing bundle with missing or different files is a foreign launcher.
      return { ...issue, kind: "mismatch" };
    }
  }
}

function inspect(layout: Layout): Inspection {
  const issues: Inspection = {};
  const entries = [
    ["loader", fileIssue(layout.game, layout.loader, layout.loaderDigest)],
    ["launcher", layout.launcher && launcherIssue(layout.game, layout.launcher)],
    ["mods", directoryIssue(layout.game, layout.mods)],
    ["disabled", directoryIssue(layout.game, layout.disabled)],
  ] as const;
  for (const [name, issue] of entries) if (issue) issues[name] = issue;
  return issues;
}

function inspectBundle(layout: Layout, missing: Inspection): Issue | undefined {
  if (missing.loader) {
    const issue = fileIssue(layout.workspace, layout.bundledLoader, layout.loaderDigest);
    if (issue) return issue;
  }
  if (missing.launcher && layout.bundledLauncher) {
    return launcherIssue(layout.workspace, layout.bundledLauncher, false);
  }
}

function makeDirectory(root: string, target: string): boolean {
  if (root === target) return false;
  const issue = directoryIssue(root, target);
  if (!issue) return false;
  if (issue.kind === "mismatch") throw new Error(`${issue.path} ${issue.reason}`);
  makeDirectory(root, dirname(target));
  try {
    mkdirSync(target);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST" || directoryIssue(root, target)) throw error;
    return false;
  }
}

// Adapted from installBundled in mod-install.ts at STS2 revision 7898013.
// Prepare and check every requested asset before putting it in the game layout.
function installBundled(layout: Layout, missing: Inspection, changed: string[]): void {
  const needsStage = missing.loader || missing.launcher;
  const stage = needsStage ? mkdtempSync(join(layout.game, ".staging-gdpatch-")) : undefined;
  try {
    if (stage && missing.loader) {
      const stagedLoader = join(stage, "loader");
      copyFileSync(layout.bundledLoader, stagedLoader, constants.COPYFILE_EXCL);
      const issue = fileIssue(stage, stagedLoader, layout.loaderDigest);
      if (issue) throw new Error(`${issue.path} ${issue.reason}`);
    }
    if (stage && missing.launcher && layout.bundledLauncher) {
      const stagedLauncher = join(stage, "launcher");
      for (const file of launcherFiles) {
        const target = join(stagedLauncher, file.path);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(join(layout.bundledLauncher, file.path), target, constants.COPYFILE_EXCL);
        if (file.executable) chmodSync(target, 0o755);
      }
      const issue = launcherIssue(stage, stagedLauncher);
      if (issue) throw new Error(`${issue.path} ${issue.reason}`);
    }
    if (stage && missing.loader) {
      makeDirectory(layout.game, dirname(layout.loader));
      try {
        // An exclusive hard link publishes the verified file without replacing an existing DLL.
        linkSync(join(stage, "loader"), layout.loader);
        changed.push(layout.loader);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || fileIssue(layout.game, layout.loader, layout.loaderDigest)) throw error;
      }
    }
    if (stage && missing.launcher && layout.launcher) {
      const target = layout.launcher;
      let created = false;
      try {
        mkdirSync(target);
        created = true;
        renameSync(join(stage, "launcher", "Contents"), join(target, "Contents"));
        changed.push(target);
      } catch (error) {
        if (created) {
          try { rmdirSync(target); } catch { /* Preserve any directory contents placed by another process. */ }
        }
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || launcherIssue(layout.game, target)) throw error;
      }
    }
    for (const name of ["mods", "disabled"] as const) {
      if (missing[name] && makeDirectory(layout.game, layout[name])) changed.push(layout[name]);
    }
  } finally {
    if (stage) rmSync(stage, { recursive: true, force: true });
  }
}

function report(status: "PASS" | "FAIL" | "PARTIAL", lines: string[], details: Record<string, unknown> = {}) {
  return {
    content: [{ type: "text" as const, text: `${status}: ${lines.join("\n")}` }],
    details: { ...details, ok: status === "PASS" },
  };
}

export function runRuntime(cwd: string, install: boolean) {
  const platform = platformKey();
  if (platform !== "mac" && platform !== "windows") {
    return report("FAIL", ["GDPatch setup supports macOS and Windows.", "NEXT: open this workspace on a supported platform."]);
  }
  if (platform === "mac" && process.arch !== "arm64") {
    return report("FAIL", ["The bundled macOS GDPatch loader requires native Apple Silicon.", "NEXT: use the native arm64 app on an Apple Silicon Mac."]);
  }
  const cfg = readModRepoConfig(cwd);
  const state = readState(cwd);
  const game = checkGameDir(typeof state.gameDir === "string" ? state.gameDir : null, cfg, platform);
  if (!game.ok || !game.path) {
    return report("FAIL", [`Game directory could not be checked (${game.reason ?? "path missing"}).`, "NEXT: run try_set_game_dir to record the game directory."], state);
  }
  const runtime = cfg.runtime as RuntimeConfig | undefined;
  const current = runtime?.platforms?.[platform];
  const modsPath = cfg.modInstall?.path?.[platform];
  if (!current || !runtime?.version || !/^[a-f0-9]{64}$/.test(current.sha256) || !modsPath) {
    throw new Error("INVALID_RUNTIME_CONFIG: expected a GDPatch layout and SHA-256 in mod-repo.json.");
  }
  const workspace = realpathSync(cwd);
  const gameDir = realpathSync(game.path);
  const vendor = scopedPath(workspace, runtime.vendorDir);
  const mods = scopedPath(gameDir, modsPath);
  const launcher = platform === "mac" ? scopedPath(gameDir, current.launcherPath ?? "") : undefined;
  const layout: Layout = {
    version: runtime.version,
    appId: String(cfg.game?.steamAppId ?? ""),
    game: gameDir,
    workspace,
    bundledLoader: scopedPath(vendor, current.loaderFile),
    bundledLauncher: launcher && scopedPath(vendor, current.launcherPath ?? ""),
    loader: scopedPath(gameDir, current.loaderPath),
    loaderDigest: current.sha256,
    launcher,
    option: launcher && launcherOption(launcher),
    mods,
    disabled: join(dirname(mods), "disabled"),
  };

  let issues = inspect(layout);
  const changed: string[] = [];
  const details = { ...state, gameDir, modInstallDir: mods, disabledDir: layout.disabled, launchOption: layout.option, changed };
  const conflicts = Object.values(issues).filter((issue) => issue.kind === "mismatch");
  const bundleIssue = install && !conflicts.length ? inspectBundle(layout, issues) : undefined;
  let writeFailure: string | undefined;
  if (install && !conflicts.length && !bundleIssue) {
    try {
      installBundled(layout, issues, changed);
    } catch (error) {
      writeFailure = String(error instanceof Error ? error.message : error);
    }
    issues = inspect(layout);
  }

  const unmet = Object.values(issues);
  let optionIssue = layout.option && checkSteamLaunchOption(layout.appId, layout.option);
  if (install && optionIssue && layout.option && !unmet.length && !bundleIssue && !writeFailure) {
    if (configureMissingSteamOption(layout.appId, layout.option)) {
      changed.push("Steam launch option for app " + layout.appId);
      optionIssue = checkSteamLaunchOption(layout.appId, layout.option);
    }
  }
  const notes = changed.map((path) => `Installed or created: ${path}`);
  if (unmet.length || bundleIssue || writeFailure) {
    const lines = ["GDPatch runtime files need attention.", ...notes];
    for (const issue of unmet) lines.push(`${issue.path} ${issue.reason}.`);
    if (bundleIssue) lines.push(`Bundled asset ${bundleIssue.path} ${bundleIssue.reason}.`);
    if (writeFailure) lines.push(`Installation stopped: ${writeFailure}`);
    if (optionIssue) lines.push(optionIssue);
    const next = conflicts.length
      ? "Review the existing paths before running install_runtime again. The tool preserves conflicting files."
      : bundleIssue
        ? "Update the workspace to restore the bundled GDPatch files."
        : writeFailure
          ? "Check write access to the game directory and run install_runtime again."
          : "Run install_runtime to add the missing GDPatch files.";
    return report(changed.length ? "PARTIAL" : "FAIL", [...lines, `NEXT: ${next}`], details);
  }
  if (optionIssue && layout.option) {
    const next = `NEXT: In Steam, open Attack of the Astrals > Properties > General > Launch Options. Use \`${layout.option}\` and keep your game arguments after \`%command%\`. Then run check_runtime.`;
    return report(install ? "PARTIAL" : "FAIL", [`GDPatch ${layout.version} files are ready.`, ...notes, optionIssue, next], details);
  }
  const checked = launcher ? "files and Steam launch option are ready" : "files are ready";
  if (platform === "mac" && layout.version === "0.2.4") {
    notes.push("NOTE: Use a disposable save on this macOS build. GDPatch can create a new run file without owner read permission.");
  }
  return report("PASS", [`GDPatch ${layout.version} ${checked}.`, ...notes], details);
}
