import { createHash } from "node:crypto";
import {
  constants,
  copyFileSync,
  createReadStream,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { cp } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import { inspectArtifacts, walkEntries } from "./mod-artifacts";
import { DISABLED_MARKER, pathStat, readManifest, relativeWithin } from "./mod-identity";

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

function chooseTarget(mods: string, disabled: string, id: string): string {
  const matches: string[] = [];
  for (const root of [mods, disabled]) {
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
  | { ok: true; target: string; disabled: boolean; changed: boolean }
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
  disabled: string,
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
    stage = mkdtempSync(join(runtimeRoot, ".pi-mod-stage-"));
    const incoming = join(stage, "incoming");
    await stageArtifacts(source, incoming, artifacts.files);
    const stagedArtifacts = inspectArtifacts(incoming);
    if (!stagedArtifacts.ok || stagedArtifacts.identity.id !== id) {
      throw new InstallConflict("The source artifacts changed during installation.");
    }
    const hash = await artifactHash(incoming);

    target = chooseTarget(mods, disabled, id);
    const original = pathStat(target);
    const marker = original ? checkMarker(target) : false;
    const originalHash = original ? await artifactHash(target) : null;
    const unchanged = originalHash === hash;
    if (originalHash && !unchanged &&
        (record?.installedDir !== basename(target) || record.artifactHash !== originalHash)) {
      throw new InstallConflict(`The existing directory differs from the recorded installation: ${target}.`);
    }

    // Finish the swap without yielding. Leave the old directory available until the
    // installation and the workspace record have both been written.
    if (!checkRuntimeDirectories(gameDir, [mods, disabled]) || chooseTarget(mods, disabled, id) !== target) {
      throw new InstallConflict("The install directories changed during installation.");
    }
    const current = pathStat(target);
    if (
      current?.ino !== original?.ino ||
      current?.mtimeMs !== original?.mtimeMs ||
      current?.ctimeMs !== original?.ctimeMs ||
      checkMarker(target) !== marker ||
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
      if (marker) {
        copyFileSync(join(target, DISABLED_MARKER), join(incoming, DISABLED_MARKER), constants.COPYFILE_EXCL);
      }
      if (original) {
        renameSync(target, join(stage, "previous"));
        previousMoved = true;
      }
      renameSync(incoming, target);
      newMoved = true;
    }
    if (recordStage) renameSync(join(recordStage, "record"), recordPath);
    previousMoved = false;
    return { ok: true, target, disabled: dirname(target) === disabled || marker, changed: !unchanged };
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
