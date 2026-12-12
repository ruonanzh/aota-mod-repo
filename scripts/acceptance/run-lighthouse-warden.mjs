import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkGameDir, readModRepoConfig, readState } from "../../.pi/lib/game-paths.ts";

const repo = resolve(import.meta.dirname, "../..");
const { values } = parseArgs({ options: { "game-dir": { type: "string" } } });
const config = readModRepoConfig(repo);
const game = checkGameDir(values["game-dir"] ?? readState(repo).gameDir, config);
if (!game.ok) throw Error(`Pass --game-dir with the Steam game directory: ${game.reason}`);

const scratch = mkdtempSync(join(realpathSync(tmpdir()), "aota-lighthouse-warden-"));
const workspace = join(scratch, "workspace");
const modDir = "your_mods/lighthouse_warden";
const preview = join(workspace, modDir, ".preview");
const probe = "lighthouse-warden-check.gd";
const logs = join(preview, "headless-runs");
try {
  cpSync(join(import.meta.dirname, "fixtures/lighthouse_warden"), join(workspace, modDir), { recursive: true });
  mkdirSync(preview);
  copyFileSync(join(import.meta.dirname, probe), join(preview, probe));
  copyFileSync(join(repo, "mod-repo.json"), join(workspace, "mod-repo.json"));
  writeFileSync(join(workspace, ".gamer-agent.local.json"), JSON.stringify({ gameDir: game.path }));
  const loaderDir = config.runtime.vendorDir;
  const loader = config.runtime.platforms[process.platform === "win32" ? "windows" : "mac"].loaderFile;
  mkdirSync(join(workspace, loaderDir), { recursive: true });
  copyFileSync(join(repo, loaderDir, loader), join(workspace, loaderDir, loader));
  if (process.platform === "darwin") {
    cpSync(join(repo, "vendor/headless"), join(workspace, "vendor/headless"), { recursive: true });
  }

  const outcome = spawnSync(process.execPath, [join(repo, "tools/headless-test/run.mjs"),
    "--mod-dir", modDir, "--probe", `${modDir}/.preview/${probe}`], {
    cwd: workspace,
    env: { ...process.env, PI_DESKTOP_DATA_DIR: join(workspace, "product-data") },
    stdio: "inherit",
  });
  if (outcome.error) throw outcome.error;
  process.exitCode = outcome.status ?? 1;
} finally {
  if (existsSync(logs)) {
    const evidence = join(scratch, "logs");
    cpSync(logs, evidence, { recursive: true });
    rmSync(workspace, { recursive: true, force: true });
    console.log("Saved Lighthouse Warden logs: " + evidence);
  } else {
    rmSync(scratch, { recursive: true, force: true });
  }
}
