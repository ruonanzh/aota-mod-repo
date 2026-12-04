import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathStat, relativeWithin } from "../../.pi/lib/mod-identity.ts";

import { scopedPath } from "../../.pi/lib/game-paths.ts";

const here = import.meta.dirname;
const godotPath = (path) => path.replaceAll(sep, "/");

export function newRunDirectory(
  gameDir,
  productRoot = process.env.PI_DESKTOP_DATA_DIR ||
    join(homedir(), ".gamer-agent-pi"),
) {
  if (!isAbsolute(productRoot))
    throw Error("Expected an absolute product data directory.");
  const requested = resolve(productRoot);
  let ancestor = requested;
  while (!pathStat(ancestor)) {
    const parent = dirname(ancestor);
    if (parent === ancestor)
      throw Error("Product data volume is unavailable: " + requested);
    ancestor = parent;
  }
  const root = resolve(realpathSync(ancestor), relative(ancestor, requested));
  if (relativeWithin(gameDir, root) !== null)
    throw Error("Product data directory is inside the game installation.");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  let parent = realpathSync(root);
  for (const segment of ["tmp", "headless", "aota-mod-repo"]) {
    parent = join(parent, segment);
    if (relativeWithin(gameDir, parent) !== null)
      throw Error("Temporary directory overlaps the game installation.");
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    if (
      !pathStat(parent)?.isDirectory() ||
      relative(parent, realpathSync(parent)) !== ""
    )
      throw Error("Expected a regular temporary directory: " + parent);
  }
  return mkdtempSync(join(parent, "run-"));
}

export function copyTestGame(source, game, platform) {
  const windows = platform === "windows";
  const original = windows ? source : join(source, "astrals_game.app");
  // Keep the executable, packs and native dependencies together. Stage our loader and mods separately.
  const omit = new Set(
    windows
      ? ["gdpatch", "winmm.dll", "override.cfg"]
      : ["contents/macos/gdpatch", "contents/resources/override.cfg"],
  );
  cpSync(original, windows ? game : join(game, "astrals_game.app"), {
    recursive: true,
    dereference: true,
    mode: constants.COPYFILE_FICLONE,
    filter(path) {
      const key = relative(original, path).split(sep).join("/").toLowerCase();
      if (omit.has(key)) return false;
      if (relativeWithin(original, realpathSync(path)) === null)
        throw Error("App link leaves the game copy: " + path);
      return true;
    },
  });
  if (!windows) {
    const init = "_steam/steam_init.txt";
    if (existsSync(join(source, init))) {
      mkdirSync(join(game, "_steam"));
      copyFileSync(join(source, init), join(game, init));
    }
  }
}

function compile(args) {
  const result = spawnSync("/usr/bin/clang", args, {
    encoding: "utf8",
    timeout: 60000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error(result.stderr?.trim() || "clang failed.");
}

export function prepareLaunch(temp, game, config, workspace, platform) {
  const windows = platform === "windows";
  const profile = join(temp, "profile"),
    tmp = join(profile, "tmp");
  const roaming = windows
    ? join(profile, "AppData/Roaming")
    : join(profile, "Library/Application Support");
  const userData = join(roaming, "isolated-data");
  mkdirSync(userData, { recursive: true });
  mkdirSync(tmp);
  const layout = config.runtime.platforms[platform];
  const loader = readFileSync(
    scopedPath(
      scopedPath(workspace, config.runtime.vendorDir),
      layout.loaderFile,
    ),
  );
  if (createHash("sha256").update(loader).digest("hex") !== layout.sha256)
    throw Error("Bundled GDPatch loader checksum mismatch.");
  const target = scopedPath(game, layout.loaderPath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, loader, { flag: "wx" });
  const settings = windows
    ? game
    : join(game, "astrals_game.app/Contents/Resources");
  const bootstrap = join(temp, "bootstrap.gd"),
    offlineSteam = join(temp, "offline-steam.gd");
  copyFileSync(join(here, "bootstrap.gd"), bootstrap);
  copyFileSync(join(here, "offline-steam.gd"), offlineSteam);
  const sections = [
    "[application]",
    "config/use_custom_user_dir=true",
    'config/custom_user_dir_name="isolated-data"',
    "[steam]",
    "initialization/initialize_on_startup=false",
    "initialization/embed_callbacks=false",
    "[autoload]",
    "SteamInit=" + JSON.stringify("*" + godotPath(offlineSteam)),
    "ModAcceptance=" + JSON.stringify("*" + godotPath(bootstrap)),
  ];
  writeFileSync(join(settings, "override.cfg"), sections.join("\n") + "\n", {
    flag: "wx",
  });
  const exe = join(game, config.game.executable[platform]);
  const env = {
    HOME: profile,
    TMPDIR: tmp,
    AOTA_TEST_HOME: profile,
    AOTA_TEST_USER_DIR: godotPath(userData),
  };
  if (windows) {
    const local = join(profile, "AppData/Local");
    mkdirSync(local, { recursive: true });
    const system = process.env.SystemRoot;
    if (process.platform === "win32" && !system)
      throw Error("Missing SystemRoot.");
    Object.assign(env, {
      USERPROFILE: profile,
      APPDATA: roaming,
      LOCALAPPDATA: local,
      TEMP: tmp,
      TMP: tmp,
    });
    if (system)
      Object.assign(env, {
        SystemRoot: system,
        WINDIR: system,
        PATH: join(system, "System32") + ";" + system,
      });
    return { command: exe, args: [], env };
  }
  const guard = join(temp, "quiet.dylib"),
    isolate = join(temp, "isolate.dylib");
  compile([
    "-O2",
    "-dynamiclib",
    join(here, "../../scripts/acceptance/quiet_crash.c"),
    "-o",
    guard,
  ]);
  compile([
    "-O2",
    "-dynamiclib",
    "-framework",
    "Foundation",
    join(here, "isolate.m"),
    "-o",
    isolate,
  ]);
  Object.assign(env, {
    PATH: "/usr/bin:/bin",
    CFFIXED_USER_HOME: profile,
    LC_ALL: "en_US.UTF-8",
    AOTA_HEADLESS_ROOT: dirname(temp),
    AOTA_LIBRARIES: [guard, isolate, target].join(":"),
  });
  if ([guard, isolate, target].some((p) => p.includes(":")))
    throw Error(
      "The macOS loader cannot use a colon in the test directory path.",
    );
  return {
    command: "/bin/sh",
    args: [
      "-c",
      'ulimit -Sn 16384 || exit 125; export DYLD_INSERT_LIBRARIES="$AOTA_LIBRARIES"; exec "$@"',
      "aota",
      exe,
    ],
    env,
  };
}

export function checkSteamProcesses(csv) {
  const images = [...csv.matchAll(/^"([^"]+)","\d+",/gm)].map((match) =>
    match[1].toLowerCase(),
  );
  if (!images.length)
    throw Error(
      "Could not verify whether the Windows Steam client is running.",
    );
  if (images.includes("steam.exe"))
    throw Error(
      "Exit the Steam client before running the Windows offline test.",
    );
}

export function requireWindowsSteamClosed() {
  if (!process.env.SystemRoot) throw Error("Missing SystemRoot.");
  const result = spawnSync(
    join(process.env.SystemRoot, "System32", "tasklist.exe"),
    ["/FO", "CSV", "/NH"],
    { encoding: "utf8", windowsHide: true, timeout: 10000 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error("Unable to check Steam processes: " + result.stderr);
  checkSteamProcesses(result.stdout);
}
