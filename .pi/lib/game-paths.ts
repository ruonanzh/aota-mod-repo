// Adapted from the STS2 game workspace. Steam library discovery and path recording
// are shared with the donor. AOTA identifies its installation by its game executable.
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

export interface ModRepoConfig {
  runtime?: unknown;
  game: {
    name: string;
    steamAppId: string;
    executable: Record<string, string>;
    installDirHint: Record<string, string>;
  };
  modInstall: { path: Record<string, string>; relativeTo: string };
  workshop: { supported: boolean };
}
function isPathMap(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (path) => typeof path === "string" && path.trim().length > 0,
    )
  );
}

export function scopedPath(root: string, name: string): string {
  if (typeof name !== "string" || name.split("/").some((part) => !part || part === "." || part === ".." || /[:\\\x00-\x1f]/.test(part))) {
    throw new Error("INVALID_RUNTIME_CONFIG: expected a relative path in mod-repo.json.");
  }
  return join(root, name);
}

export function readModRepoConfig(cwd: string): ModRepoConfig {
  const file = join(cwd, "mod-repo.json");
  let config: ModRepoConfig;
  try {
    config = JSON.parse(readFileSync(file, "utf8"));
  } catch (cause) {
    throw new Error(`INVALID_WORKSPACE_CONFIG: Cannot read or parse ${file}.`, {
      cause,
    });
  }
  const platform = platformKey();
  const game = config?.game;
  const install = config?.modInstall;
  if (
    typeof game?.name !== "string" ||
    !game.name.trim() ||
    !isPathMap(game.executable) ||
    !isPathMap(install?.path) ||
    install.relativeTo !== "gameDir" ||
    (game.installDirHint !== undefined && !isPathMap(game.installDirHint))
  ) {
    throw new Error(
      `INVALID_WORKSPACE_CONFIG: Check game.name, game.executable, game.installDirHint and modInstall in ${file}.`,
    );
  }
  if (
    !Object.keys(game.executable).length ||
    !Object.keys(install.path).length
  ) {
    throw new Error(
      `INVALID_WORKSPACE_CONFIG: Missing platform paths in ${file}.`,
    );
  }
  for (const key of ["mac", "windows"]) {
    if (key !== platform && !game.executable[key] && !install.path[key])
      continue;
    for (const [field, path] of [
      ["game.executable", game.executable[key]],
      ["modInstall.path", install.path[key]],
    ]) {
      if (
        !path ||
        path
          .split(/[\\/]/)
          .some(
            (part) =>
              !part || part === "." || part === ".." || part.includes(":"),
          )
      ) {
        throw new Error(
          `INVALID_WORKSPACE_CONFIG: Expected a relative path in ${field}.${key} in ${file}.`,
        );
      }
    }
  }
  return config;
}
export interface RuntimeState {
  gameDir?: string | null;
  modInstallDir?: string | null;
  [key: string]: unknown;
}
const STATE_PATH_KEYS = ["gameDir", "modInstallDir"] as const;

export function workshopSupported(cfg: ModRepoConfig): boolean | null {
  const value = cfg.workshop?.supported;
  return typeof value === "boolean" ? value : null;
}

export interface PathVerdict {
  ok: boolean;
  path: string | null;
  reason?: string;
  /** 给 agent 的下一步（可执行、面向玩家可读） */
  next?: string;
}

export const platformKey = (): string =>
  process.platform === "win32"
    ? "windows"
    : process.platform === "darwin"
      ? "mac"
      : "linux";

export const statePath = (cwd: string): string =>
  join(cwd, ".gamer-agent.local.json");

export function readState(cwd: string): RuntimeState {
  const file = statePath(cwd);
  try {
    const state = JSON.parse(readFileSync(file, "utf8")) as RuntimeState;
    for (const key of STATE_PATH_KEYS) {
      const value = state[key];
      if (typeof value === "string" && value.trim())
        state[key] = expandHome(value);
    }
    return state;
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      throw new Error(
        `INVALID_WORKSPACE_STATE: Could not read valid JSON from ${file}. Repair or move the file, then retry.`,
        { cause },
      );
    }
    return {};
  }
}

export function writeState(cwd: string, patch: RuntimeState): RuntimeState {
  const next = { ...readState(cwd), ...patch };
  const file = statePath(cwd);
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  let ownsTemp = false;
  try {
    mkdirSync(dirname(file), { recursive: true });
    const fd = openSync(tmp, "wx");
    ownsTemp = true;
    try {
      writeFileSync(fd, `${JSON.stringify(next, null, 2)}\n`);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  } catch (cause) {
    if (ownsTemp) {
      try {
        rmSync(tmp, { force: true });
      } catch {
        /* Preserve the original write error. */
      }
    }
    throw new Error(
      `STATE_WRITE_FAILED: Cannot write the workspace state file at ${file}.`,
      { cause },
    );
  }
  return next;
}

export const expandHome = (p: string): string => {
  const t = p.trim();
  if (t !== "~" && !t.startsWith("~/")) return t;
  return join(process.env.HOME ?? process.env.USERPROFILE ?? "", t.slice(2));
};

export function resolveUserPath(cwd: string, path: string): string {
  if (typeof path !== "string" || !path.trim()) {
    throw new Error("INVALID_PATH_INPUT: Supply a nonempty path.");
  }
  return resolve(cwd, expandHome(path));
}

export function modInstallDirFor(
  gameDir: string,
  cfg: ModRepoConfig,
  platform = platformKey(),
): string | null {
  const rel = cfg.modInstall?.path?.[platform];
  return typeof rel === "string" && rel.trim() ? join(gameDir, rel) : null;
}

const NEXT_SKILL =
  "The 'setup-workspace' skill has the full procedure (auto-discovery, using the player's hints, and what to ask if nothing works).";

export function checkGameDir(
  dir: string | null | undefined,
  cfg: ModRepoConfig,
  platform = platformKey(),
): PathVerdict {
  const p = dir ? resolve(expandHome(dir)) : null;
  const marker = cfg.game.executable[platform];
  if (!p || !marker)
    return {
      ok: false,
      path: p,
      reason: p ? "unsupported game platform" : "no game directory was given",
      next: NEXT_SKILL,
    };
  let isGame = false;
  try {
    isGame = statSync(join(p, marker)).isFile();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
  }
  if (!isGame) {
    return {
      ok: false,
      path: p,
      reason: `the game executable is missing: ${marker}`,
      next: "Use try_set_game_dir to find the game directory.",
    };
  }
  return { ok: true, path: p };
}
export function checkModInstallDir(
  dir: string | null | undefined,
  cfg: ModRepoConfig,
  platform = platformKey(),
  pairedGameDir?: string | null,
): PathVerdict {
  const p = dir ? resolve(expandHome(dir)) : null;
  const layout = cfg.modInstall.path[platform];
  if (p && layout) {
    const game = pairedGameDir
      ? resolve(expandHome(pairedGameDir))
      : layout.split(/[\\/]/).reduce((parent) => dirname(parent), p);
    const expected = resolve(game, layout);
    const normalized = (path: string) =>
      platform === "windows" ? path.toLowerCase() : path;
    if (
      normalized(p) === normalized(expected) &&
      checkGameDir(game, cfg, platform).ok
    )
      return { ok: true, path: p };
  }
  return {
    ok: false,
    path: p,
    reason:
      "expected the GDPatch mods directory under a verified game installation",
    next: NEXT_SKILL,
  };
}

function readRegistrySteamPath(): string | null {
  try {
    const out = execFileSync(
      "reg",
      ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"],
      {
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/i);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

function parseLibraryFolders(steamRoot: string): string[] {
  try {
    const text = readFileSync(
      join(steamRoot, "steamapps", "libraryfolders.vdf"),
      "utf8",
    );
    const roots: string[] = [];
    const re = /"path"\s+"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null)
      roots.push(m[1].replace(/\\\\/g, "\\"));
    return roots;
  } catch {
    return [];
  }
}

function steamRoots(platform: string): string[] {
  const roots: string[] = [];
  if (platform === "windows") {
    const fromRegistry = readRegistrySteamPath();
    if (fromRegistry) roots.push(fromRegistry);
    for (const p of [
      "C:\\Program Files (x86)\\Steam",
      "C:\\Program Files\\Steam",
    ])
      roots.push(p);
  } else if (platform === "mac") {
    const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
    if (home) roots.push(join(home, "Library", "Application Support", "Steam"));
  }
  return [...new Set(roots)];
}

function discoverSteamLibraryRoots(platform: string): string[] {
  const roots = steamRoots(platform);
  const all = [...roots];
  for (const r of roots) {
    for (const lib of parseLibraryFolders(r)) {
      if (!all.includes(lib)) all.push(lib);
    }
  }
  return all;
}

export interface TriedCandidate {
  path: string;
  reason?: string;
}

export function gameDirCandidates(
  cfg: ModRepoConfig,
  state: RuntimeState,
  platform = platformKey(),
  explicit?: string,
): string[] {
  const out: string[] = [];
  const push = (v: unknown) => {
    if (typeof v === "string" && v.trim()) out.push(v);
  };
  if (explicit?.trim()) push(explicit);
  push(state.gameDir);
  push(cfg.game?.installDirHint?.[platform]);
  // 各 Steam 库的 steamapps/common/<游戏目录名>（目录名取自 installDirHint 的 basename，
  // 比 cfg.game.name 可靠——后者是显示名，未必等于文件夹名）。
  const folder =
    basename(cfg.game?.installDirHint?.[platform] ?? "") || cfg.game?.name;
  if (folder) {
    for (const root of discoverSteamLibraryRoots(platform)) {
      push(join(root, "steamapps", "common", folder));
    }
  }
  return [...new Set(out)];
}

export function discoverGameDir(
  cfg: ModRepoConfig,
  state: RuntimeState,
  platform = platformKey(),
  explicit?: string,
): { gameDir: string | null; tried: TriedCandidate[] } {
  const tried: TriedCandidate[] = [];
  for (const c of gameDirCandidates(cfg, state, platform, explicit)) {
    const v = checkGameDir(c, cfg, platform);
    if (v.ok) return { gameDir: v.path ?? c, tried }; // 存绝对路径：不把 ~/... 写进状态
    tried.push({ path: c, reason: v.reason });
  }
  return { gameDir: null, tried };
}

export function pathsFromGameDir(
  gameDir: string,
  cfg: ModRepoConfig,
  platform = platformKey(),
) {
  return { modInstallDir: modInstallDirFor(gameDir, cfg, platform) };
}
type PathKind = "gameDir";

export interface PathOutcome {
  kind: PathKind;
  status: "PASS" | "WARN" | "FAIL";
  given: string | null;
  recorded: string | null;
  /** WARN/FAIL 的原因（为什么给的那条不算数） */
  reason?: string;
  /** 给 agent 的下一步 */
  next?: string;
}

const ASK_PLAYER =
  "Automatic discovery failed as well. Ask the player for the correct path (say what you already tried), then call this setter again with it. The 'setup-workspace' skill has what to ask for.";

function record(cwd: string, cfg: ModRepoConfig, gameDir: string): void {
  writeState(cwd, { gameDir, ...pathsFromGameDir(gameDir, cfg) });
}
function derivedWarnings(modInstallDir: string | null): string[] {
  if (!modInstallDir || !existsSync(modInstallDir))
    return [
      "The GDPatch mod directory is missing. Run check_runtime to check setup.",
    ];
  return [];
}

export type EnsureOutcome =
  | {
      status: "already";
      gameDir: string;
      modInstallDir: string | null;
      warnings: string[];
    }
  | {
      status: "recorded";
      gameDir: string;
      modInstallDir: string | null;
      warnings: string[];
    }
  | { status: "missing"; reason: string };

export function ensureGameDir(cwd: string, cfg: ModRepoConfig): EnsureOutcome {
  const platform = platformKey();
  const state = readState(cwd);
  const remembered = checkGameDir(
    typeof state.gameDir === "string" ? state.gameDir : null,
    cfg,
    platform,
  );
  if (remembered.ok) {
    const d = pathsFromGameDir(remembered.path as string, cfg, platform);
    const same = (state.modInstallDir ?? null) === (d.modInstallDir ?? null);
    if (same) {
      return {
        status: "already",
        gameDir: remembered.path as string,
        modInstallDir: d.modInstallDir,

        warnings: derivedWarnings(d.modInstallDir),
      };
    }
  }
  const { gameDir } = discoverGameDir(cfg, state, platform);
  if (!gameDir) {
    return {
      status: "missing",
      reason:
        "automatic discovery did not find the game (this platform's Steam locations and every library were searched)",
    };
  }
  record(cwd, cfg, gameDir);
  const d = pathsFromGameDir(gameDir, cfg, platform);
  return {
    status: "recorded",
    gameDir,
    modInstallDir: d.modInstallDir,

    warnings: derivedWarnings(d.modInstallDir),
  };
}

export function setPathWithFallback(
  cwd: string,
  cfg: ModRepoConfig,
  kind: PathKind,
  givenRaw: string,
): PathOutcome {
  const given = resolveUserPath(cwd, givenRaw);

  const v = checkGameDir(given, cfg);
  if (v.ok) {
    record(cwd, cfg, given);
    return { kind, status: "PASS", given, recorded: given };
  }

  const fallback = discoverGameDir(cfg, readState(cwd));
  if (fallback.gameDir) {
    record(cwd, cfg, fallback.gameDir);
    return {
      kind,
      status: "WARN",
      given,
      recorded: fallback.gameDir,
      reason: v.reason,
      next: `The path you passed did not pass validation, so ${fallback.gameDir} was located and recorded instead. Tell the player which path is actually in use.`,
    };
  }

  return {
    kind,
    status: "FAIL",
    given,
    recorded: null,
    reason: `${v.reason} (automatic discovery failed)`,
    next: ASK_PLAYER,
  };
}

export function formatPathOutcome(o: PathOutcome): {
  text: string;
  ok: boolean;
  status: PathOutcome["status"];
} {
  if (o.status === "PASS")
    return {
      text: `PASS: recorded ${o.kind} ${o.recorded} (validated).`,
      ok: true,
      status: o.status,
    };
  if (o.status === "WARN")
    return {
      text:
        `WARN: the ${o.kind} you passed (${o.given}) did not pass validation - ${o.reason}.\n` +
        `Recorded ${o.recorded} instead.\nNEXT: ${o.next ?? "Tell the player which path is actually in use."}`,
      ok: true,
      status: o.status,
    };
  return {
    text: `FAIL: could not record ${o.kind}.\nGiven: ${o.given ?? "(none)"}\nReason: ${o.reason ?? "unknown"}.\nNEXT: ${o.next ?? ASK_PLAYER}`,
    ok: false,
    status: o.status,
  };
}
