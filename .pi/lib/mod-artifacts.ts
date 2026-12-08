import { closeSync, fstatSync, openSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";
import { MANIFEST_FILE, pathStat, readManifest, readUtf8, type ModIdentity } from "./mod-identity.ts";

type FileEntry = { path: string; directory: boolean };

export function* walkEntries(
  root: string,
  skip: (relativePath: string) => boolean,
  prefix = "",
): Generator<FileEntry> {
  const directory = prefix ? join(root, prefix) : root;
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  )) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (skip(path)) continue;
    if (entry.isDirectory()) {
      yield { path, directory: true };
      yield* walkEntries(root, skip, path);
    } else if (entry.isFile()) {
      yield { path, directory: false };
    } else {
      throw new Error(`Expected a regular file or directory at ${path}.`);
    }
  }
}

function checkPck(path: string) {
  const fd = openSync(path, "r");
  try {
    const header = Buffer.alloc(40);
    const got = readSync(fd, header);
    const size = fstatSync(fd, { bigint: true }).size;
    const version = header.readUInt32LE(4);
    const offset = version === 2 ? 96n : header.readBigUInt64LE(32);
    if (
      got !== header.length ||
      header.toString("ascii", 0, 4) !== "GDPC" ||
      ![2, 3, 4].includes(version) ||
      offset < 40n ||
      offset + 4n > size
    ) {
      throw new Error("data.pck must have a readable Godot pack header.");
    }
  } finally {
    closeSync(fd);
  }
}

type ArtifactResult =
  | { ok: true; identity: ModIdentity; files: string[]; checks: string[] }
  | { ok: false; reason: string };

/**
 * GDPatch loads patcher.lua independently. It prefers data.pck to loose data.
 * A loose tree can supply replacement assets or a mod.tscn/mod.gd entry.
 */
export function inspectArtifacts(modDir: string): ArtifactResult {
  const manifest = readManifest(modDir);
  if (!manifest.ok) return manifest;
  const files = [MANIFEST_FILE];
  const checks = [MANIFEST_FILE];
  try {
    const patcherPath = join(modDir, "patcher.lua");
    const patcher = pathStat(patcherPath);
    if (patcher) {
      if (!patcher.isFile()) throw new Error("patcher.lua must be a regular file.");
      readUtf8(patcherPath);
      files.push("patcher.lua");
      checks.push("patcher.lua encoding");
    }

    const pckPath = join(modDir, "data.pck");
    const pck = pathStat(pckPath);
    const loose = pathStat(join(modDir, "data"));
    if (pck) {
      if (!pck.isFile()) throw new Error("data.pck must be a regular file.");
      checkPck(pckPath);
      files.push("data.pck");
      checks.push("data.pck header");
    } else if (loose) {
      if (!loose.isDirectory()) throw new Error("data must be a regular directory.");
      const skipPreview = (path: string) => path.split("/").includes(".preview");
      for (const entry of walkEntries(modDir, skipPreview, "data")) {
        if (!entry.directory) files.push(entry.path);
      }
      const entryDir = `data/gdpatch/mods/${manifest.identity.id}`;
      const entry = [`${entryDir}/mod.tscn`, `${entryDir}/mod.gd`].find((path) => files.includes(path));
      const otherEntry = files.find((path) =>
        /^data\/gdpatch\/mods\/[^/]+\/mod\.(tscn|gd)$/.test(path) && !path.startsWith(`${entryDir}/`),
      );
      if (otherEntry) {
        throw new Error(`The mod entry ${otherEntry} does not match the manifest ID. Put the entry under ${entryDir}.`);
      }
      if (entry) readUtf8(join(modDir, entry));
      if (files.some((path) => path.startsWith("data/"))) checks.push(entry ?? "loose data files");
    }
    if (files.length === 1) {
      throw new Error("Add loose data files, data.pck, or patcher.lua to the mod directory.");
    }
    return { ok: true, identity: manifest.identity, files, checks };
  } catch (error) {
    return { ok: false, reason: (error as Error).message.replace(/\s+/g, " ").slice(0, 500) };
  }
}
