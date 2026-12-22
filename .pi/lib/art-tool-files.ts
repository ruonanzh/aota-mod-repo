import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readGpl } from "./art-gpl.ts";
import { jpegDimensions, referenceFormat, webpDimensions } from "./player-reference-format.ts";
import { decodePng } from "./art-png.ts";
import { pathStat, relativeWithin, resolveModDir } from "./mod-identity.ts";
import { enlargePng, normalizePalette } from "./static-art.ts";

export type ArtToolContext = Pick<ExtensionContext, "cwd" | "hasUI" | "sessionManager" | "ui">;
export type ArtSettingsSource = Pick<ExtensionAPI, "getSettings">;
export const ART_REPOSITORY = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
export const MAX_REFERENCE_BYTES = 20_000_000;
const MAX_LOCAL_PNG_BYTES = 128 * 1024 * 1024;
export const MAX_METADATA_BYTES = 64 * 1024;
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

export function requireArtPrompt(prompt: string | undefined): string {
  if (typeof prompt !== "string" || !prompt.trim() || Buffer.byteLength(prompt) > MAX_METADATA_BYTES / 2) {
    throw new Error("INVALID_PROMPT");
  }
  return prompt;
}

export function invalidPath(): never {
  throw new Error("INVALID_PATH");
}

export function pathParts(input: string): string[] {
  if (typeof input !== "string") invalidPath();
  const parts = input.split(/[\\/]/);
  if (parts.some((part) => !part || part === "." || part === ".." || /[<>:"|?*\x00-\x1f]|[. ]$/.test(part) ||
    /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))) invalidPath();
  return parts;
}

export function portablePath(root: string, path: string): string {
  const relative = relativeWithin(root, path);
  if (!relative) invalidPath();
  return relative.split(sep).join("/");
}

/** lstat every path component, including the leaf, before touching a file. */
export function checkedPath(root: string, path: string, kind: "file" | "directory") {
  if (!pathStat(root)?.isDirectory()) invalidPath();
  const parts = pathParts(portablePath(root, path));
  let current = root;
  let stat = null;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    stat = pathStat(current);
    if (!stat) return null;
    const last = index === parts.length - 1;
    if (last && kind === "file" ? !stat.isFile() : !stat.isDirectory()) invalidPath();
  }
  return stat;
}

export function readChecked(root: string, path: string, limit = MAX_LOCAL_PNG_BYTES): Buffer | undefined {
  const stat = checkedPath(root, path, "file");
  if (!stat) return undefined;
  if (stat.size > limit) throw new Error("INPUT_TOO_LARGE");
  return readFileSync(path);
}

export function readRequired(root: string, path: string, limit?: number): Buffer {
  const bytes = readChecked(root, path, limit);
  if (!bytes) throw new Error("INPUT_NOT_FOUND");
  return bytes;
}

/** Only editable review files opt into replacement. Generated assets are write-once. */
export function publish(root: string, path: string, bytes: Buffer, mode: "once" | "replace" = "once"): void {
  const previous = mode === "once" ? readChecked(root, path) : undefined;
  if (previous) {
    if (!previous.equals(bytes)) throw new Error("OUTPUT_CONFLICT");
    return;
  }
  const parent = dirname(path);
  if (!checkedPath(root, parent, "directory")) invalidPath();
  const temp = join(parent, `${randomUUID()}.tmp`);
  writeFileSync(temp, bytes, { flag: "wx", flush: true });
  try {
    if (!checkedPath(root, parent, "directory")) invalidPath();
    if (mode === "replace") {
      checkedPath(root, path, "file");
      renameSync(temp, path);
      return;
    }
    linkSync(temp, path);
  } catch (error) {
    if (mode === "replace" || (error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (!readChecked(root, path)?.equals(bytes)) throw new Error("OUTPUT_CONFLICT");
  } finally {
    if (checkedPath(root, temp, "file")) unlinkSync(temp);
  }
}

export function findBoundMod(ctx: ArtToolContext, workspace: string, params: { modDir?: string }): string {
  const entries = ctx.sessionManager.getEntries();
  if (entries.some((entry) => entry.type === "custom" && entry.customType === "game-helper")) {
    throw new Error("HELPER_READ_ONLY");
  }
  const entry = entries.findLast((entry) => entry.type === "custom" && entry.customType === "mod");
  const binding = entry?.type === "custom" ? (entry.data as { modPath?: string } | undefined)?.modPath : undefined;
  if (!binding) throw new Error("NO_BOUND_MOD");
  const bound = resolveModDir(ctx.cwd, binding, true);
  if (params.modDir !== undefined) {
    const requested = resolveModDir(workspace, join(...pathParts(params.modDir)), true);
    if (requested !== bound) throw new Error("WRONG_MOD");
  }
  if (!checkedPath(workspace, bound, "directory")) invalidPath();
  return bound;
}

export function modFile(workspace: string, mod: string, input: string, extension?: string): string {
  const path = join(workspace, ...pathParts(input));
  if (!relativeWithin(mod, path) || (extension && !path.toLowerCase().endsWith(extension))) invalidPath();
  return path;
}

export function jobPath(workspace: string, mod: string, prefix: string, name: string | undefined): string {
  if (!name || !NAME_PATTERN.test(name)) throw new Error("INVALID_NAME");
  const job = join(mod, ".preview", prefix + name);
  checkedPath(workspace, job, "directory");
  return job;
}

export function reserveJob(workspace: string, job: string): boolean {
  const preview = dirname(job);
  if (!checkedPath(workspace, preview, "directory")) mkdirSync(preview, { recursive: true });
  if (!checkedPath(workspace, preview, "directory")) invalidPath();
  try {
    mkdirSync(job);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (!checkedPath(workspace, job, "directory")) invalidPath();
    return false;
  }
}

export function getPalette(workspace: string, mod: string, input?: string | readonly string[]): string[] | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== "string") return normalizePalette(input);
  const text = readRequired(workspace, modFile(workspace, mod, input), MAX_METADATA_BYTES).toString("utf8");
  const palette = input.toLowerCase().endsWith(".gpl")
    ? readGpl(text)
    : text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return normalizePalette(palette);
}

export function prepareImage(bytes: Buffer): Buffer {
  const { width, height } = decodePng(bytes);
  const scale = Math.ceil(32 / Math.min(width, height));
  return scale > 1 ? enlargePng(bytes, scale) : bytes;
}

export const PLAYER_REFERENCE_FILES = ["identity.png", "identity.jpg", "identity.webp"] as const;

export function readPlayerReference(workspace: string, mod: string, input?: string) {
  if (input === undefined) return undefined;
  const path = modFile(workspace, mod, input);
  const extension = extname(path).toLowerCase();
  if (![".png", ".jpg", ".jpeg", ".webp"].includes(extension)) invalidPath();
  const bytes = readRequired(workspace, path, MAX_REFERENCE_BYTES);
  const format = referenceFormat(bytes);
  if (format !== (extension === ".jpg" ? "jpeg" : extension.slice(1))) throw new Error("INVALID_PLAYER_REF");
  if (format === "png") return { name: "identity.png", bytes: prepareImage(bytes) };
  const [width, height] = format === "jpeg" ? jpegDimensions(bytes) : webpDimensions(bytes);
  if (width < 32 || height < 32) throw new Error("REFERENCE_TOO_SMALL");
  return { name: format === "jpeg" ? "identity.jpg" : "identity.webp", bytes };
}

export function imageUri(bytes: Buffer): string {
  if (bytes.length > MAX_REFERENCE_BYTES) throw new Error("REFERENCE_TOO_LARGE");
  return `data:image/${referenceFormat(bytes)};base64,${bytes.toString("base64")}`;
}
