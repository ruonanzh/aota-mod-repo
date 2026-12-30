import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parse } from "../../vendor/smol-toml/index.cjs";

export const MANIFEST_FILE = "gdpatch_mod.toml";
export const DISABLED_MARKER = "gdpatch_disabled";

export function pathStat(path: string) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
}

export function relativeWithin(root: string, path: string) {
  const result = relative(root, path);
  return result !== ".." && !result.startsWith(`..${sep}`) && !isAbsolute(result) ? result : null;
}

export function resolveModDir(workspace: string, input: string, forInstall = false): string {
  if (typeof input !== "string" || !input.trim()) {
    throw new Error("INVALID_MOD_DIR: Supply an existing mod directory.");
  }
  const modDir = resolve(workspace, input);
  if (!pathStat(modDir)?.isDirectory()) {
    throw new Error(`INVALID_MOD_DIR: Expected a regular mod directory at ${modDir}.`);
  }
  const physical = realpathSync(modDir);
  if (forInstall) {
    const root = realpathSync(workspace);
    const writable = join(root, "your_mods");
    const lexicalParent = dirname(modDir);
    if (pathStat(lexicalParent)?.isDirectory() && pathStat(writable)?.isDirectory() &&
        realpathSync(lexicalParent) === writable && dirname(physical) === writable) return physical;
    throw new Error("INVALID_MOD_DIR: Install from your_mods/<mod name> without symbolic links.");
  }
  return physical;
}

export function readUtf8(path: string) {
  return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
}

function isTable(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function checkMeta(meta: unknown) {
  if (meta === undefined) return;
  if (!isTable(meta)) throw new Error("meta must be a table.");
  for (const key of ["name", "version", "description", "website"]) {
    if (meta[key] !== undefined && typeof meta[key] !== "string") {
      throw new Error(`meta.${key} must be a string.`);
    }
  }
  if (meta.authors !== undefined &&
      (!Array.isArray(meta.authors) || meta.authors.some((author) => typeof author !== "string"))) {
    throw new Error("meta.authors must be an array of strings.");
  }
}

function checkConfig(config: unknown) {
  if (config === undefined) return;
  if (!isTable(config)) throw new Error("config must be a table.");
  for (const [sectionName, section] of Object.entries(config)) {
    if (!isTable(section)) throw new Error(`config.${sectionName} must be a table.`);
    for (const [key, value] of Object.entries(section)) {
      const label = `config.${sectionName}.${key}`;
      if (!isTable(value)) throw new Error(`${label} must be a table.`);
      for (const field of ["name", "description"]) {
        if (value[field] !== undefined && typeof value[field] !== "string") {
          throw new Error(`${label}.${field} must be a string.`);
        }
      }
      if (value.hidden !== undefined && typeof value.hidden !== "boolean") {
        throw new Error(`${label}.hidden must be a boolean.`);
      }
      if (value.type !== undefined &&
          !["string", "number", "boolean", "array", "table"].some((type) => type === value.type)) {
        throw new Error(`${label}.type must be string, number, boolean, array, or table.`);
      }
    }
  }
}

export interface ModIdentity {
  id: string;
}

export type ManifestResult =
  | { ok: true; identity: ModIdentity }
  | { ok: false; reason: string };

export function assertModId(id: unknown): asserts id is string {
  if (typeof id !== "string" || !/^[\p{Alphabetic}\p{N}_]+$/u.test(id)) {
    throw new Error("id must contain only letters, digits, or underscores.");
  }
  if (/^gdpatch$/i.test(id) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/i.test(id)) {
    throw new Error("id is reserved. Choose a different mod ID.");
  }
}

/**
 * GDPatch v0.2.4 identifies mods by manifest ID.
 * The installation directory name can differ from the ID.
 * The mod ID is also a path component in the GDPatch entry directory.
 * https://github.com/GDPatch/GDPatch/blob/v0.2.4/crates/gdpatch/src/mods/mod.rs
 */
export function readManifest(modDir: string): ManifestResult {
  const manifestPath = join(modDir, MANIFEST_FILE);
  if (!pathStat(manifestPath)?.isFile()) {
    return { ok: false, reason: `Expected a regular ${MANIFEST_FILE} file in the mod directory.` };
  }
  try {
    const data: unknown = parse(readUtf8(manifestPath));
    if (!isTable(data)) throw new Error("Expected a TOML table.");
    const id = data.id;
    assertModId(id);
    checkMeta(data.meta);
    checkConfig(data.config);
    return {
      ok: true,
      identity: { id },
    };
  } catch (error) {
    const reason = (error as Error).message.replace(/\s+/g, " ").slice(0, 500);
    return { ok: false, reason: `${MANIFEST_FILE}: ${reason}` };
  }
}

// GDPatch only registers enabled directories. A directory name is not a mod ID.
export function activeModPaths(mods: string, id: string): string[] {
  const paths: string[] = [];
  for (const entry of readdirSync(mods, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const dir = join(mods, entry.name);
    if (pathStat(join(dir, DISABLED_MARKER))) continue;
    const manifest = readManifest(dir);
    if (manifest.ok && manifest.identity.id === id) paths.push(dir);
  }
  return paths;
}
