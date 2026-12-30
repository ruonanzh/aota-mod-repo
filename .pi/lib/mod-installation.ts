import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { cp } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import { inspectArtifacts } from "./mod-artifacts";
import { activeModPaths, assertModId, DISABLED_MARKER, pathStat, readManifest, relativeWithin } from "./mod-identity.ts";

interface InstallRecord {
  name: string;
  installedDir: string;
  installRoot: string;
}

const retry = "Resolve the reported conflict or check write access, then run install_mod again.";
class InstallConflict extends Error {
  readonly next: string;
  constructor(message: string, next = retry) {
    super(message);
    this.next = next;
  }
}

export function checkRuntimeDirectories(gameDir: string, roots: string[]) {
  for (const root of roots) {
    const inside = relativeWithin(gameDir, root);
    if (!inside) return false;
    let cursor = gameDir;
    for (const segment of inside.split(sep)) {
      cursor = join(cursor, segment);
      if (!pathStat(cursor)?.isDirectory()) return false;
    }
  }
  return true;
}

function readRecord(path: string): Partial<InstallRecord> | null {
  const stat = pathStat(path);
  if (!stat) return null;
  if (!stat.isFile())
    throw new InstallConflict(
      "The workspace install record is not a regular file.\nRecord: " + path,
      "Check the install record path before retrying.",
    );
  const raw = readFileSync(path, "utf8");
  try {
    const record = JSON.parse(raw);
    assertModId(record.name);
    const dir = record.installedDir;
    if (typeof dir !== "string" || !dir || /[\\/:\0]/.test(dir) || dir === "." || dir === "..") return {};
    // Only names this project can allocate are valid. Copying a project can also copy its receipt.
    const project = basename(dirname(path));
    if (record.installRoot && dir !== project &&
        !(dir.startsWith(project) && /^_pimod(?:[1-9]\d*)?$/.test(dir.slice(project.length)))) return {};
    return record;
  } catch {
    return {};
  }
}

function selectTarget(source: string, mods: string, id: string, record: Partial<InstallRecord> | null) {
  const notes: string[] = [];
  const preferred = basename(source);
  let owned: string | undefined;
  let updated = false;
  if (record?.installedDir && record.installRoot === mods) {
    const path = join(mods, record.installedDir);
    const stat = pathStat(path);
    if (stat?.isSymbolicLink()) throw new InstallConflict("The mod installation path is missing or unsafe.");
    const manifest = stat?.isDirectory() ? readManifest(path) : null;
    if (!stat || (stat.isDirectory() && (!manifest?.ok || manifest.identity.id === record.name))) {
      owned = path;
      updated = !!stat;
      if (record.name !== id)
        notes.push(`The mod ID changed from ${record.name} to ${id}. Existing saves or dependencies may still reference the previous ID.`);
    } else {
      notes.push("The recorded directory belongs to another mod. The existing files were left unchanged.");
    }
  } else if (record) {
    notes.push(record.installedDir && record.installRoot
      ? "The recorded installation belongs to a different game directory. The previous installation was left unchanged."
      : "The previous install record was invalid. A new installation path was recorded.");
  }

  const conflict = activeModPaths(mods, id).find(path => path !== owned);
  if (conflict) {
    // An old digest cannot bind the receipt to one of several game installations.
    if (record?.installedDir && !record.installRoot && record.name === id)
      throw new InstallConflict(
        `Cannot confirm ownership of the existing installation for "${id}".\nExisting path: ${conflict}`,
        "Confirm which project owns the existing copy before replacing it.",
      );
    throw new InstallConflict(
      `GDPatch mod ID "${id}" is already in use.\nExisting path: ${conflict}`,
      "Check which project owns this mod ID. Choose a different ID for an independent mod.",
    );
  }
  if (owned) return { target: owned, notes, updated };
  let target = join(mods, preferred);
  for (let n = 0; ; n++) {
    const occupant = pathStat(target);
    if (!occupant) break;
    if (occupant.isSymbolicLink()) throw new InstallConflict("The mod installation path is missing or unsafe.");
    if (n === 0) notes.push("The preferred directory was occupied. The existing files were left unchanged.");
    target = join(mods, preferred + "_pimod" + (n || ""));
  }
  return { target, notes, updated };
}

type InstallResult =
  | { ok: true; target: string; updated: boolean; enabled: boolean; notes: string[] }
  | { ok: false; reason: string; detail: string; next: string };

async function stageArtifacts(source: string, staged: string, files: string[]) {
  mkdirSync(staged);
  for (const file of files) {
    const to = join(staged, file);
    const from = join(source, file);
    if (!checkRuntimeDirectories(source, dirname(from) === source ? [] : [dirname(from)]) ||
        !pathStat(from)?.isFile()) {
      throw new InstallConflict(`The source artifact changed during installation: ${file}.`);
    }
    mkdirSync(dirname(to), { recursive: true });
    await cp(from, to, { dereference: false, force: false, errorOnExist: true });
  }
}

const installsInProgress = new Set<string>();

export async function installArtifacts(
  source: string,
  gameDir: string,
  mods: string,
  artifacts: Extract<ReturnType<typeof inspectArtifacts>, { ok: true }>,
): Promise<InstallResult> {
  const id = artifacts.identity.id;
  const recordPath = join(source, ".pi-mod.json");
  if (installsInProgress.has(mods) || installsInProgress.has(source))
    return { ok: false, reason: "IN_PROGRESS", detail: `An installation for ${id} is in progress.`, next: retry };
  installsInProgress.add(mods);
  installsInProgress.add(source);
  let stage: string | undefined;
  let recordStage: string | undefined;
  let previous: string | undefined;
  let placed = false;
  let target = "";
  try {
    stage = mkdtempSync(join(dirname(mods), ".pi-mod-stage-"));
    const incoming = join(stage, "incoming");
    await stageArtifacts(source, incoming, artifacts.files);

    // Select and replace without yielding. Never infer ownership from file contents.
    if (!checkRuntimeDirectories(gameDir, [mods]) || realpathSync(source) !== source || !pathStat(source)?.isDirectory())
      throw new InstallConflict("The installation target or workspace project changed during installation.",
        "Check the current project and installation path, then retry.");
    const selection = selectTarget(source, mods, id, readRecord(recordPath));
    target = selection.target;
    const { updated } = selection;
    const marker = pathStat(join(target, DISABLED_MARKER));
    if (marker) {
      if (!marker.isFile()) throw new InstallConflict(`Expected a regular ${DISABLED_MARKER} file at ${target}.`);
      copyFileSync(join(target, DISABLED_MARKER), join(incoming, DISABLED_MARKER));
      selection.notes.push("The existing gdpatch_disabled marker was preserved.");
    }
    const record: InstallRecord = { name: id, installedDir: basename(target), installRoot: mods };
    recordStage = mkdtempSync(join(source, ".pi-mod-record-"));
    writeFileSync(join(recordStage, "record"), JSON.stringify(record, null, 2) + "\n", { flag: "wx", mode: 0o600 });

    if (updated ? !pathStat(target)?.isDirectory() : pathStat(target) !== null)
      throw new InstallConflict("The installation target or workspace project changed during installation.",
        "Check the current project and installation path, then retry.");
    if (updated) {
      const backup = join(stage, "previous");
      renameSync(target, backup);
      previous = backup;
    }
    renameSync(incoming, target);
    placed = true;
    const installed = inspectArtifacts(target);
    if (!installed.ok || installed.identity.id !== id || installed.files.length !== artifacts.files.length ||
        installed.files.some((file, index) => file !== artifacts.files[index]))
      throw new InstallConflict(`The installed files failed verification for ${id}.`);
    renameSync(join(recordStage, "record"), recordPath);
    previous = undefined;
    return { ok: true, target, updated, enabled: !marker, notes: selection.notes };
  } catch (error) {
    const restored = Boolean(previous);
    try {
      if (placed) renameSync(target, join(stage!, "incoming"));
      if (previous) {
        renameSync(previous, target);
        previous = undefined;
      }
    } catch {
      return {
        ok: false, reason: "RESTORE_FAILED",
        detail: "Could not restore the previous installation.\nPreserved copy: " + (previous ?? target),
        next: `Restore the preserved copy to ${target} before retrying.`,
      };
    }
    const note = restored ? "\nNOTE: The previous installation was restored." : "";
    if (error instanceof InstallConflict)
      return { ok: false, reason: "INSTALL_CONFLICT", detail: error.message + note, next: error.next };
    return {
      ok: false, reason: "COPY_FAILED",
      detail: `Could not install "${id}".\n` + (error as Error).message.replace(/\s+/g, " ").slice(0, 500) + note,
      next: "Check the reported path and write permissions, then retry.",
    };
  } finally {
    try {
      if (recordStage) rmSync(recordStage, { recursive: true, force: true });
      if (stage && !previous) rmSync(stage, { recursive: true, force: true });
    } finally {
      installsInProgress.delete(mods);
      installsInProgress.delete(source);
    }
  }
}
