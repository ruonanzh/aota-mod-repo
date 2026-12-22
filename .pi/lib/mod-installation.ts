import { createHash } from "node:crypto";
import {
  createReadStream,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { cp } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import { inspectArtifacts, walkEntries } from "./mod-artifacts";
import { assertModId, DISABLED_MARKER, pathStat, readManifest, relativeWithin } from "./mod-identity";

interface InstallRecord {
  name: string;
  installedDir: string;
  artifactHash?: string;
}

function readRecord(path: string): InstallRecord | null {
  const stat = pathStat(path);
  if (!stat) return null;
  if (!stat.isFile()) throw new InstallConflict(`Expected a regular file at ${path}.`);
  try {
    const record = JSON.parse(readFileSync(path, "utf8")) as Partial<InstallRecord>;
    if (
      typeof record.name === "string" &&
      typeof record.installedDir === "string" &&
      (record.artifactHash === undefined || (typeof record.artifactHash === "string" && /^[a-f0-9]{64}$/.test(record.artifactHash)))
    ) return record as InstallRecord;
  } catch {
    // Preserve the file when it does not contain a readable ownership record.
  }
  throw new InstallConflict(`Could not read the mod install record at ${path}.`);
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

class InstallConflict extends Error {}

function chooseTarget(gameDir: string, mods: string, id: string): string {
  const legacy = join(dirname(mods), "disabled");
  const roots = pathStat(legacy) ? [mods, legacy] : [mods];
  if (!checkRuntimeDirectories(gameDir, roots)) throw new InstallConflict("The mod installation path is missing or unsafe.");
  const matches: string[] = [];
  for (const root of roots) {
    const target = join(root, id);
    const dir = pathStat(target);
    if (dir) {
      if (!dir.isDirectory()) throw new InstallConflict(`The install path is occupied: ${target}.`);
      matches.push(target);
    }

    // GDPatch keys mods by manifest ID regardless of the directory name.
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.name === id) continue;
      const candidate = join(root, entry.name);
      if (entry.name.toLowerCase() === id.toLowerCase()) {
        throw new InstallConflict(`A directory or file with the same name already exists at ${candidate}.`);
      }
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        const manifest = readManifest(candidate);
        if (manifest.ok && manifest.identity.id === id) {
          throw new InstallConflict(`Another directory already uses mod ID ${id}: ${candidate}.`);
        }
      }
    }
  }
  if (matches.length > 1) {
    throw new InstallConflict(`Mod ID ${id} exists in both mods and disabled.`);
  }
  return matches[0] ?? join(mods, id);
}

async function artifactHash(dir: string) {
  const tree = createHash("sha256");
  for (const entry of walkEntries(dir, (path) => path === DISABLED_MARKER)) {
    tree.update(JSON.stringify(entry));
    if (entry.directory) continue;
    const file = createHash("sha256");
    for await (const chunk of createReadStream(join(dir, entry.path))) file.update(chunk);
    tree.update(file.digest());
  }
  return tree.digest("hex");
}

function checkMarker(target: string) {
  const marker = pathStat(join(target, DISABLED_MARKER));
  if (marker && !marker.isFile()) {
    throw new InstallConflict(`Expected a regular ${DISABLED_MARKER} file at ${target}.`);
  }
  return Boolean(marker);
}

type InstallResult =
  | { ok: true; target: string; changed: boolean }
  | { ok: false; reason: string; detail: string };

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
  const runtimeRoot = dirname(mods);
  const key = join(runtimeRoot, id.toLowerCase());
  if (installsInProgress.has(key)) {
    return { ok: false, reason: "IN_PROGRESS", detail: `An installation for ${id} is in progress.` };
  }
  installsInProgress.add(key);
  let stage: string | undefined;
  let recordStage: string | undefined;
  let previousMoved = false;
  let newMoved = false;
  let target: string | undefined;
  try {
    const project = pathStat(source);
    if (!project?.isDirectory() || realpathSync(source) !== source) {
      throw new InstallConflict("The workspace mod directory moved before installation.");
    }
    const recordPath = join(source, ".pi-mod.json");
    const record = readRecord(recordPath);
    if (record && record.name !== id) {
      throw new InstallConflict("Uninstall the previously recorded mod before changing its ID.");
    }
    stage = mkdtempSync(join(runtimeRoot, ".pi-mod-stage-"));
    const incoming = join(stage, "incoming");
    await stageArtifacts(source, incoming, artifacts.files);
    const stagedArtifacts = inspectArtifacts(incoming);
    if (!stagedArtifacts.ok || stagedArtifacts.identity.id !== id) {
      throw new InstallConflict("The source artifacts changed during installation.");
    }
    const hash = await artifactHash(incoming);

    target = chooseTarget(gameDir, mods, id);
    const original = pathStat(target);
    if (dirname(target) !== mods || checkMarker(target)) {
      throw new InstallConflict("An inactive copy from an earlier installation exists. Uninstall the recorded copy before reinstalling.");
    }
    const originalHash = original ? await artifactHash(target) : null;
    const unchanged = originalHash === hash;
    if (originalHash && !unchanged &&
        (record?.installedDir !== basename(target) || record.artifactHash !== originalHash)) {
      throw new InstallConflict(`The existing directory differs from the recorded installation: ${target}.`);
    }

    // Finish the swap without yielding. Leave the old directory available until the
    // installation and the workspace record have both been written.
    if (chooseTarget(gameDir, mods, id) !== target) {
      throw new InstallConflict("The install directories changed during installation.");
    }
    const current = pathStat(target);
    if (
      current?.ino !== original?.ino ||
      current?.mtimeMs !== original?.mtimeMs ||
      current?.ctimeMs !== original?.ctimeMs ||
      checkMarker(target) ||
      JSON.stringify(readRecord(recordPath)) !== JSON.stringify(record)
    ) {
      throw new InstallConflict("The installed mod or workspace record changed during installation.");
    }

    const next: InstallRecord = { name: id, installedDir: basename(target), artifactHash: hash };
    const needsRecord = JSON.stringify(record) !== JSON.stringify(next);
    const currentProject = pathStat(source);
    if (!currentProject?.isDirectory() || currentProject.ino !== project.ino ||
        currentProject.dev !== project.dev || realpathSync(source) !== source) {
      throw new InstallConflict("The workspace mod directory changed during installation.");
    }
    if (needsRecord) {
      recordStage = mkdtempSync(join(source, ".pi-mod-record-"));
      writeFileSync(join(recordStage, "record"), `${JSON.stringify(next, null, 2)}\n`, {
        flag: "wx",
        mode: 0o600,
      });
    }

    if (!unchanged) {
      if (original) {
        renameSync(target, join(stage, "previous"));
        previousMoved = true;
      }
      renameSync(incoming, target);
      newMoved = true;
    }
    const installed = inspectArtifacts(target);
    if (!installed.ok || installed.identity.id !== id || checkMarker(target) ||
        installed.files.length !== stagedArtifacts.files.length ||
        installed.files.some((file, index) => file !== stagedArtifacts.files[index])) {
      throw new InstallConflict(`The installed files failed verification for ${id}.`);
    }
    if (recordStage) renameSync(join(recordStage, "record"), recordPath);
    previousMoved = false;
    return { ok: true, target, changed: !unchanged };
  } catch (error) {
    try {
      if (newMoved) renameSync(target!, join(stage!, "incoming"));
      if (previousMoved) {
        renameSync(join(stage!, "previous"), target!);
        previousMoved = false;
      }
    } catch {
      return {
        ok: false,
        reason: "RESTORE_FAILED",
        detail: `Could not restore the previous installation. Inspect the game directory and ${stage}.`,
      };
    }
    return {
      ok: false,
      reason: error instanceof InstallConflict ? "INSTALL_CONFLICT" : "COPY_FAILED",
      detail: (error as Error).message.replace(/\s+/g, " ").slice(0, 500),
    };
  } finally {
    try {
      if (recordStage) rmSync(recordStage, { recursive: true, force: true });
      if (stage && !previousMoved) rmSync(stage, { recursive: true, force: true });
    } finally {
      installsInProgress.delete(key);
    }
  }
}

// Uninstall by the last installed identity, even if the player has edited the draft since then.
export async function uninstallArtifacts(source: string, gameDir: string, mods: string): Promise<InstallResult> {
  const recordPath = join(source, ".pi-mod.json");
  let lockKey: string | undefined;
  let stage: string | undefined;
  let moved: string | undefined;
  let committed = false;
  try {
    const project = pathStat(source);
    const record = readRecord(recordPath);
    let id: string;
    if (record) {
      assertModId(record.name);
      if (record.installedDir !== record.name) throw new InstallConflict("Invalid directory in the install record.");
      id = record.name;
    } else {
      const manifest = readManifest(source);
      if (!manifest.ok) throw new InstallConflict("No install record or usable mod ID was found.");
      id = manifest.identity.id;
    }
    const key = join(dirname(mods), id.toLowerCase());
    if (installsInProgress.has(key)) return { ok: false, reason: "IN_PROGRESS", detail: `An operation for ${id} is in progress.` };
    installsInProgress.add(key);
    lockKey = key;
    const target = chooseTarget(gameDir, mods, id);
    if (pathStat(target)) {
      if (!record) throw new InstallConflict(`No workspace install record owns ${target}.`);
      const installed = readManifest(target);
      if (!installed.ok || installed.identity.id !== id) throw new InstallConflict("The installed manifest does not match the recorded mod.");
      checkMarker(target);
      stage = mkdtempSync(join(dirname(mods), ".pi-mod-remove-"));
      let expected = record.artifactHash;
      if (!expected) {
        // Older records have no digest. Require a byte-identical copy of the workspace artifacts.
        const artifacts = inspectArtifacts(source);
        if (!artifacts.ok || artifacts.identity.id !== id) throw new InstallConflict("Cannot verify the legacy install record against the workspace mod.");
        const sample = join(stage, "expected");
        await stageArtifacts(source, sample, artifacts.files);
        expected = await artifactHash(sample);
      }
      if (await artifactHash(target) !== expected) throw new InstallConflict(`Installed files have changed: ${target}.`);
      if (chooseTarget(gameDir, mods, id) !== target) throw new InstallConflict("The installation moved during uninstall.");
      renameSync(target, join(stage, "previous"));
      moved = target;
      // Verify the directory actually moved before deleting it, including any files added during the first read.
      const previous = join(stage, "previous");
      if (!pathStat(previous)?.isDirectory()) throw new InstallConflict("The installation changed during uninstall.");
      checkMarker(previous);
      if (await artifactHash(previous) !== expected) throw new InstallConflict("The installed files changed during uninstall.");
    }
    const current = pathStat(source);
    if (!current?.isDirectory() || current.ino !== project?.ino || current.dev !== project.dev ||
        realpathSync(source) !== source || JSON.stringify(readRecord(recordPath)) !== JSON.stringify(record)) {
      throw new InstallConflict("The workspace mod or its install record changed during uninstall.");
    }
    if (pathStat(chooseTarget(gameDir, mods, id))) {
      throw new InstallConflict("Another installed copy appeared during uninstall.");
    }
    if (record) unlinkSync(recordPath);
    committed = true;
    if (stage) {
      try {
        rmSync(stage, { recursive: true });
      } catch {
        return { ok: false, reason: "UNINSTALL_CLEANUP", detail: `Uninstalled ${id}. Could not delete the temporary directory at ${stage}.` };
      }
    }
    return { ok: true, target, changed: Boolean(moved) };
  } catch (err) {
    if (moved && stage) {
      try {
        if (!checkRuntimeDirectories(gameDir, [dirname(moved)]) || pathStat(moved)) throw new Error("Cannot restore to the original directory.");
        renameSync(join(stage, "previous"), moved);
        moved = undefined;
      } catch {
        return { ok: false, reason: "RESTORE_FAILED", detail: `Restore the preserved copy from ${stage} before retrying.` };
      }
    }
    return { ok: false, reason: "UNINSTALL_FAILED", detail: (err as Error).message.replace(/\s+/g, " ").slice(0, 500) };
  } finally {
    try {
      if (stage && !committed && !moved) rmSync(stage, { recursive: true, force: true });
    } finally {
      if (lockKey) installsInProgress.delete(lockKey);
    }
  }
}
