// Host settings live outside the installed mod and its integrity manifest.
import { randomUUID } from "node:crypto";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkGameDir, modInstallDirFor, readModRepoConfig, readState } from "../.pi/lib/game-paths.ts";

export const defaultPort = 39731;

export function serverFile(game, config, platform) {
  const mods = modInstallDirFor(game, config, platform);
  if (!mods) throw new Error("Missing mod installation path");
  return join(dirname(mods), "astral_trio_server.json");
}

function validate(port) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Expected UDP port 1024-65535");
  return port;
}

async function checkFree(port) {
  const socket = createSocket("udp4");
  try {
    socket.bind({ address: "127.0.0.1", port, exclusive: true });
    await once(socket, "listening");
  } finally {
    socket.close();
  }
}

export async function configure(file, action, value) {
  if (!["show", "set", "reset"].includes(action) || (action === "set") !== (value !== undefined))
    throw new Error("Usage: trio-port.mjs show | set <local-port> | reset");
  const dir = dirname(file);
  if (realpathSync(dir) !== dir) throw new Error("Unexpected GDPatch directory link");
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Error("Expected a regular settings file");
  const settings = stat ? JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) : { server_port: defaultPort };
  const current = validate(settings?.server_port);
  if (action === "show") return { file, port: current, changed: false };
  const port = action === "reset" ? defaultPort : validate(/^\d+$/.test(value) ? Number(value) : NaN);
  if (current === port) return { file, port, changed: false };
  await checkFree(port);
  const temp = file + "." + randomUUID();
  try {
    writeFileSync(temp, JSON.stringify({ ...settings, server_port: port }) + "\n", { flag: "wx" });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
  return { file, port, changed: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.cwd();
  const config = readModRepoConfig(root);
  const game = checkGameDir(readState(root).gameDir, config);
  if (!game.ok) throw new Error("Record the game directory first");
  if (process.argv.length > 4) throw new Error("Unexpected argument");
  console.log(JSON.stringify(await configure(serverFile(realpathSync(game.path), config), ...process.argv.slice(2))));
}
