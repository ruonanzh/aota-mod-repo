import { createHash } from "node:crypto";
import {
  constants, chmodSync, closeSync, copyFileSync, fstatSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, utimesSync, writeFileSync, type Stats,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { checkGameDir, platformKey, readModRepoConfig, readState, scopedPath } from "./game-paths";
import { checkSteamLaunchOption, configureMissingSteamOption, launcherOption } from "./runtime-steam";

interface PlatformRuntime {
  loaderFile: string;
  loaderPath: string;
  sha256: string;
  previousSha256?: string;
  buildLabel?: string;
  launcherPath?: string;
}

interface RuntimeConfig {
  version: string;
  vendorDir: string;
  platforms: Partial<Record<"mac" | "windows", PlatformRuntime>>;
}

const launcherPlist = "Contents/Info.plist";
const launcherPlistSha256 = "199f7f7a8606e2d8afeb9e64620c515b66ab47b58e3c19b5932b4de2e0f6148d";
const previousLauncherPlistSha256 = "79bc360cf6954256e26daa58795d8842ddbee9f9b7a6beed62ccc269613d7003";
const launcherIcon = "Contents/Resources/icon.icns";
const launcherFiles = [
  { path: launcherPlist, sha256: launcherPlistSha256 },
  { path: "Contents/MacOS/start-astrals", sha256: "1bb914504ffa03315327a63ac8c003616e432ed101ec682ebe12083537cb9592", executable: true },
];

interface Layout {
  appId: string;
  game: string;
  workspace: string;
  bundledLoader: string;
  bundledLauncher?: string;
  loader: string;
  loaderDigest: string;
  previousLoaderDigest?: string;
  launcher?: string;
  option?: string;
  mods: string;
}

interface Issue {
  path: string;
  kind: "missing" | "mismatch" | "update";
  reason: string;
}

type FileState = { stat: Stats } | Issue;
type RequiredItem = "loader" | "launcher" | "mods";
type Inspection = Partial<Record<RequiredItem, Issue>>;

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

function readRegularFile(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) throw new Error("The file changed during inspection");
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function fileIssue(
  root: string, path: string, expected: string, options: { executable?: boolean; previous?: string } = {},
): Issue | undefined {
  const state = scopedStat(root, path);
  if (!("stat" in state)) return state;
  if (!state.stat.isFile()) return { path, kind: "mismatch", reason: "is not a regular file" };
  if (options.executable && !(state.stat.mode & 0o111)) return { path, kind: "mismatch", reason: "is not executable" };
  try {
    const bytes = options.previous ? readRegularFile(path) : readFileSync(path);
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (options.previous) {
      const latest = scopedStat(root, path);
      if (!("stat" in latest)) return latest;
      const before = state.stat;
      const after = latest.stat;
      if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
          before.ctimeMs !== after.ctimeMs || before.mtimeMs !== after.mtimeMs) {
        return { path, kind: "mismatch", reason: "changed while it was being checked" };
      }
    }
    if (digest === expected) return;
    if (digest === options.previous) return { path, kind: "update", reason: "is a previous GDPatch loader and needs an update" };
    return { path, kind: "mismatch", reason: "has a SHA-256 mismatch" };
  } catch {
    return { path, kind: "mismatch", reason: "could not be read" };
  }
}

function loaderIssue(layout: Layout): Issue | undefined {
  return fileIssue(layout.game, layout.loader, layout.loaderDigest, { previous: layout.previousLoaderDigest });
}

function regularFileIssue(root: string, path: string): Issue | undefined {
  const state = scopedStat(root, path);
  if (!("stat" in state)) return state;
  if (!state.stat.isFile()) return { path, kind: "mismatch", reason: "is not a regular file" };
}

function launcherIssue(root: string, path: string, installed = true): Issue | undefined {
  const directory = directoryIssue(root, path);
  if (directory) return directory;
  let previousPlist: Issue | undefined;
  for (const file of launcherFiles) {
    const target = join(path, file.path);
    const issue = fileIssue(root, target, file.sha256, { executable: installed && file.executable });
    if (!issue) continue;
    if (installed && file.path === launcherPlist && !fileIssue(root, target, previousLauncherPlistSha256)) {
      previousPlist = { ...issue, kind: "update" };
      continue;
    }
    // An existing bundle with missing or different launcher files is foreign.
    return { ...issue, kind: "mismatch" };
  }
  if (!installed) return;
  const icon = regularFileIssue(root, join(path, launcherIcon));
  if (icon) return icon.kind === "missing" ? { ...icon, kind: "update" } : icon;
  return previousPlist;
}

function inspect(layout: Layout): Inspection {
  const issues: Inspection = {};
  const entries = [
    ["loader", loaderIssue(layout)],
    ["launcher", layout.launcher && launcherIssue(layout.game, layout.launcher)],
    ["mods", directoryIssue(layout.game, layout.mods)],
  ] as const;
  for (const [name, issue] of entries) if (issue) issues[name] = issue;
  return issues;
}

function inspectBundle(layout: Layout, issues: Inspection): Issue | undefined {
  if (issues.loader) {
    const issue = fileIssue(layout.workspace, layout.bundledLoader, layout.loaderDigest);
    if (issue) return issue;
  }
  if (issues.launcher && layout.bundledLauncher) {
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

function updateLauncher(root: string, target: string, staged: string): boolean {
  const issue = launcherIssue(root, target);
  if (!issue) return false;
  if (issue.kind !== "update") throw new Error(`${issue.path} ${issue.reason}`);

  // Publish the icon first so the previous launcher still works if setup stops here.
  const icon = join(target, launcherIcon);
  makeDirectory(root, dirname(icon));
  try {
    linkSync(join(staged, launcherIcon), icon);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST" || regularFileIssue(root, icon)) throw error;
  }
  const plist = join(target, launcherPlist);
  if (!fileIssue(root, plist, previousLauncherPlistSha256)) {
    renameSync(join(staged, launcherPlist), plist);
  } else {
    const current = fileIssue(root, plist, launcherPlistSha256);
    if (current) throw new Error(`${current.path} ${current.reason}`);
  }
  // Refresh the bundle's timestamp so macOS reloads the icon.
  const now = new Date();
  utimesSync(target, now, now);
  return true;
}

// Adapted from installBundled in mod-install.ts at STS2 revision 7898013.
// Prepare and check every requested asset before putting it in the game layout.
function installBundled(layout: Layout, issues: Inspection, changed: string[]): void {
  const needsStage = issues.loader?.kind === "missing" || issues.launcher;
  const stage = needsStage ? mkdtempSync(join(layout.game, ".staging-gdpatch-")) : undefined;
  const update = issues.loader?.kind === "update";
  let updateStage: string | undefined;
  try {
    if (update) {
      const parent = dirname(layout.loader);
      const issue = directoryIssue(layout.game, parent);
      if (issue) throw new Error(`${issue.path} ${issue.reason}`);
      updateStage = mkdtempSync(join(parent, ".staging-gdpatch-"));
    }
    const loaderStage = issues.loader && (updateStage ?? stage);
    const stagedLoader = loaderStage && join(loaderStage, "loader");
    if (loaderStage && stagedLoader) {
      copyFileSync(layout.bundledLoader, stagedLoader, constants.COPYFILE_EXCL);
      const issue = fileIssue(loaderStage, stagedLoader, layout.loaderDigest);
      if (issue) throw new Error(`${issue.path} ${issue.reason}`);
    }
    if (stage && issues.launcher && layout.bundledLauncher) {
      const stagedLauncher = join(stage, "launcher");
      for (const file of launcherFiles) {
        const target = join(stagedLauncher, file.path);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(join(layout.bundledLauncher, file.path), target, constants.COPYFILE_EXCL);
        if (file.executable) chmodSync(target, 0o755);
      }
      const sourceIcon = join(layout.game, "astrals_game.app", launcherIcon);
      const sourceIssue = regularFileIssue(layout.game, sourceIcon);
      if (sourceIssue) throw new Error(`${sourceIssue.path} ${sourceIssue.reason}`);
      const stagedIcon = join(stagedLauncher, launcherIcon);
      mkdirSync(dirname(stagedIcon), { recursive: true });
      writeFileSync(stagedIcon, readRegularFile(sourceIcon), { flag: "wx" });
      const issue = launcherIssue(stage, stagedLauncher);
      if (issue) throw new Error(`${issue.path} ${issue.reason}`);
    }
    if (stagedLoader && update) {
      // Recheck after staging in case another installer changed the loader.
      const issue = loaderIssue(layout);
      if (issue?.kind === "update") {
        renameSync(stagedLoader, layout.loader);
        changed.push(layout.loader);
      } else if (issue) {
        throw new Error(`${issue.path} ${issue.reason}`);
      }
    } else if (stagedLoader) {
      makeDirectory(layout.game, dirname(layout.loader));
      try {
        // An exclusive hard link publishes the verified file without replacing an existing DLL.
        linkSync(stagedLoader, layout.loader);
        changed.push(layout.loader);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || fileIssue(layout.game, layout.loader, layout.loaderDigest)) throw error;
      }
    }
    if (stage && issues.launcher?.kind === "update" && layout.launcher) {
      if (updateLauncher(layout.game, layout.launcher, join(stage, "launcher"))) changed.push(layout.launcher);
    } else if (stage && issues.launcher && layout.launcher) {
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
    if (issues.mods && makeDirectory(layout.game, layout.mods)) changed.push(layout.mods);
  } finally {
    if (updateStage) rmSync(updateStage, { recursive: true, force: true });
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
  const previousLoaderDigest = platform === "mac" ? current.previousSha256 : undefined;
  if (previousLoaderDigest !== undefined && (typeof previousLoaderDigest !== "string" || !/^[a-f0-9]{64}$/.test(previousLoaderDigest))) {
    throw new Error("INVALID_RUNTIME_CONFIG: expected a previous macOS GDPatch SHA-256 in mod-repo.json.");
  }
  const workspace = realpathSync(cwd);
  const gameDir = realpathSync(game.path);
  const vendor = scopedPath(workspace, runtime.vendorDir);
  const mods = scopedPath(gameDir, modsPath);
  const launcher = platform === "mac" ? scopedPath(gameDir, current.launcherPath ?? "") : undefined;
  const buildLabel = platform === "mac" && current.buildLabel ? ` (${current.buildLabel})` : "";
  const runtimeName = `GDPatch ${runtime.version}${buildLabel}`;
  const layout: Layout = {
    appId: String(cfg.game?.steamAppId ?? ""),
    game: gameDir,
    workspace,
    bundledLoader: scopedPath(vendor, current.loaderFile),
    bundledLauncher: launcher && scopedPath(vendor, current.launcherPath ?? ""),
    loader: scopedPath(gameDir, current.loaderPath),
    loaderDigest: current.sha256,
    previousLoaderDigest,
    launcher,
    option: launcher && launcherOption(launcher),
    mods,
  };

  let issues = inspect(layout);
  const changed: string[] = [];
  const details = { ...state, gameDir, modInstallDir: mods, launchOption: layout.option, changed };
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
    const next = unmet.some((issue) => issue.kind === "mismatch")
      ? "Review the existing paths before running install_runtime again. The tool preserves conflicting files."
      : bundleIssue
        ? "Update the workspace to restore the bundled GDPatch files."
        : writeFailure
          ? "Check write access to the game directory and run install_runtime again."
          : issues.loader?.kind === "update"
            ? "Run install_runtime to update the GDPatch loader and add any missing runtime files."
            : "Run install_runtime to add the missing GDPatch files.";
    return report(changed.length ? "PARTIAL" : "FAIL", [...lines, `NEXT: ${next}`], details);
  }
  if (optionIssue && layout.option) {
    const next = `NEXT: In Steam, open Attack of the Astrals > Properties > General > Launch Options. Use \`${layout.option}\` and keep your game arguments after \`%command%\`. Then run check_runtime.`;
    return report(install ? "PARTIAL" : "FAIL", [`${runtimeName} files are ready.`, ...notes, optionIssue, next], details);
  }
  const checked = launcher ? "files and Steam launch option are ready" : "files are ready";
  return report("PASS", [`${runtimeName} ${checked}.`, ...notes], details);
}
