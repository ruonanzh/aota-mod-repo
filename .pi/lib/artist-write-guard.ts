import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { lstat, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

type ParentEntry = { type?: string; customType?: string; data?: { modPath?: string } };

async function readParentMod(parentFile: string | undefined): Promise<string | undefined> {
  if (!parentFile) return undefined;
  try {
    const lines = (await readFile(parentFile, "utf8")).trim().split("\n");
    const entries = lines.filter(Boolean).map((line) => JSON.parse(line) as ParentEntry);
    if (entries.some((entry) => entry?.type === "custom" && entry.customType === "game-helper")) return undefined;
    const binding = entries.findLast((entry) => entry?.type === "custom" && entry.customType === "mod");
    const modPath = binding?.data?.modPath;
    if (typeof modPath === "string" && isAbsolute(modPath)) return modPath;
  } catch {
    return undefined;
  }
}

function resolveWritePath(cwd: string, path: string): string {
  // Match the path aliases accepted by Pi's built-in write and edit tools.
  let target = path.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ").replace(/^@/, "");
  if (process.platform === "win32" && !target.includes("\\")) {
    const drive = /^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i.exec(target);
    if (drive) target = `${drive[1]}:/${drive[2] ?? ""}`;
  }
  if (target === "~") return homedir();
  if (target.startsWith("~/") || (process.platform === "win32" && target.startsWith("~\\"))) {
    return resolve(homedir(), `.${target.slice(1)}`);
  }
  return resolve(cwd, target.startsWith("file://") ? fileURLToPath(target) : target);
}

function outside(location: string): boolean {
  return location === ".." || location.startsWith(`..${sep}`) || isAbsolute(location);
}

// Check existing links before allowing Pi to create any missing directories.
async function withinBinding(modPath: string, target: string): Promise<boolean> {
  const location = relative(modPath, target);
  if (!location || outside(location) || !(await lstat(modPath)).isDirectory()) return false;
  const root = await realpath(modPath);
  let cursor = root;
  for (const part of location.split(sep)) {
    cursor = join(cursor, part);
    let stat;
    try {
      stat = await lstat(cursor);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
      throw error;
    }
    if (stat.isSymbolicLink()) {
      cursor = await realpath(cursor);
      if (outside(relative(root, cursor))) return false;
    }
  }
  return true;
}

export default function artistWriteGuard(pi: ExtensionAPI): void {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "write" && event.toolName !== "edit") return;
    const modPath = await readParentMod(ctx.sessionManager.getHeader()?.parentSession);
    if (!modPath) return { block: true, reason: "MOD_DIRECTORY_REQUIRED" };

    const { path } = event.input as { path?: string };
    try {
      if (typeof path === "string" && await withinBinding(modPath, resolveWritePath(ctx.cwd, path))) return;
    } catch {
      // An unreadable binding or unresolved link cannot authorize the write.
    }
    return { block: true, reason: "MOD_WRITE_DENIED" };
  });
}
