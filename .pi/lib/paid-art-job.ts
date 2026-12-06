import { rmdirSync } from "node:fs";
import { join } from "node:path";
import { decodePng } from "./art-png.ts";
import {
  checkedPath, MAX_METADATA_BYTES, portablePath, publish, readChecked, reserveJob,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { askMeshyPermissionResult, getMeshyConfig, type MeshySettings } from "./meshy.ts";
import { MeshyImageError, requestMeshyImage, validMeshyTaskId } from "./meshy-image.ts";

export type ConsentDialog = { title: string; message: string };
export type GenerationReceipt = {
  version: 1;
  region: MeshySettings["region"];
  prompt: string;
  aspectRatio: string;
  background: "opaque" | "transparent";
};
export type PreparedArtJob<T extends GenerationReceipt> = {
  receipt: (region: GenerationReceipt["region"]) => T;
  uploads: string[];
  files: Array<{ name: string; bytes: Buffer }>;
};
export type ArtJobFailure = { code: string; taskId?: string; raw?: string; reason?: string };

export function readGenerationReceipt(workspace: string, job: string): object | undefined {
  const data = readChecked(workspace, join(job, "task.json"), MAX_METADATA_BYTES);
  if (!data) return undefined;
  const saved = JSON.parse(data.toString("utf8")) as Partial<GenerationReceipt> | null;
  if (!saved || saved.version !== 1 || !saved.region || !["cn", "global"].includes(saved.region) || typeof saved.prompt !== "string") {
    throw new Error("INVALID_TASK_RECEIPT");
  }
  return saved;
}

function readTaskId(workspace: string, job: string): string | undefined {
  const saved = readChecked(workspace, join(job, "task-id.txt"), 256)?.toString("utf8").trim();
  if (saved !== undefined && !validMeshyTaskId(saved)) throw new Error("INVALID_TASK_RECEIPT");
  return saved;
}

function saveReceipt<T extends GenerationReceipt>(workspace: string, job: string, recipe: T, prepared: PreparedArtJob<T>) {
  const metadata = Buffer.from(JSON.stringify(recipe, null, 2) + "\n");
  if (metadata.byteLength > MAX_METADATA_BYTES) throw new Error("METADATA_TOO_LARGE");
  for (const { name, bytes } of prepared.files) publish(workspace, join(job, name), bytes);
  publish(workspace, join(job, "task.json"), metadata);
}

export function failureCode(error: unknown, fallback: string, signal?: AbortSignal): string {
  if (signal?.aborted) return "CANCELLED";
  if (error instanceof MeshyImageError) return error.code;
  if (error instanceof Error) {
    const code = error.message.match(/^[A-Z][A-Z0-9_]+(?=:|$)/)?.[0];
    if (code) return code;
  }
  return fallback;
}

export function meshFailureReason(error: unknown): string | undefined {
  if (error instanceof MeshyImageError) return error.message;
  return undefined;
}

type PaidArtJob<T extends GenerationReceipt, R> = {
  pi: ArtSettingsSource;
  ctx: ArtToolContext;
  workspace: string;
  job: string;
  taskId?: string;
  signal?: AbortSignal;
  dialog: ConsentDialog;
  prepare: () => Promise<PreparedArtJob<T>>;
  restore: () => T | undefined;
  finish: (recipe: T, input: Buffer, raw: string, taskId?: string) => Promise<R>;
  failed: (error: ArtJobFailure) => R;
  failureReason?: (error: unknown) => string | undefined;
};

const activeJobs = new Set<string>();

/** Coordinate submission, durable task IDs, and cached download reuse for both art flows. */
export async function runPaidArtJob<T extends GenerationReceipt, R>({
  pi, ctx, workspace, job, taskId, signal, dialog, prepare, restore, finish, failed, failureReason = meshFailureReason,
}: PaidArtJob<T, R>): Promise<R> {
  if (taskId !== undefined && !validMeshyTaskId(taskId)) throw new Error("INVALID_TASK_ID");
  const alreadyExists = checkedPath(workspace, job, "directory");
  const fail = (code: string, raw?: string, reason?: string) => failed({ code, taskId, raw, reason });
  if (activeJobs.has(job)) return fail("OUTPUT_BUSY");
  if (!taskId && alreadyExists) {
    taskId = readTaskId(workspace, job);
    return fail(taskId ? "EXISTING_TASK" : "OUTPUT_EXISTS");
  }
  let recipe: T | undefined;
  let prepared: PreparedArtJob<T> | undefined;
  let prior: string | undefined;
  if (taskId) {
    recipe = restore();
    if (!recipe) return fail("MISSING_TASK_RECEIPT");
    prior = readTaskId(workspace, job);
    if (prior && prior !== taskId) throw new Error("TASK_MISMATCH");
  } else {
    prepared = await prepare();
  }

  if (activeJobs.has(job)) return fail("OUTPUT_BUSY");
  activeJobs.add(job);
  const rawPath = join(job, "raw.png");
  let raw: Buffer | undefined;
  try {
    if (signal?.aborted) return fail("CANCELLED");
    if (prepared && !reserveJob(workspace, job)) {
      taskId = readTaskId(workspace, job);
      return fail(taskId ? "EXISTING_TASK" : "OUTPUT_EXISTS");
    }
    try {
      if (prior && taskId === prior) raw = readChecked(workspace, rawPath);
      if (!raw) {
        const config = await getMeshyConfig(pi, ctx);
        if (recipe && recipe.region !== config.region) return fail("TASK_REGION_MISMATCH");
        if (prepared) {
          const consent = await askMeshyPermissionResult(ctx, config, { ...dialog, signal });
          if (signal?.aborted) return fail("CANCELLED");
          if (consent !== "confirmed") {
            const reason = consent === "cancelled"
              ? "The player selected Cancel in the Meshy confirmation dialog."
              : "Meshy generation was not confirmed.";
            return fail("CREDIT_DECLINED", undefined, `${reason} No Meshy task was submitted and no Meshy credits were charged.`);
          }
          recipe = prepared.receipt(config.region);
          saveReceipt(workspace, job, recipe, prepared);
        }
        raw = await requestMeshyImage({
          baseUrl: config.baseUrl, apiKey: config.apiKey, prompt: recipe?.prompt, refs: prepared?.uploads,
          aspectRatio: recipe?.aspectRatio, background: recipe?.background, taskId, signal,
          recordTask: async (id) => {
            taskId = id;
            publish(workspace, join(job, "task-id.txt"), Buffer.from(`${id}\n`));
          },
        });
        try {
          decodePng(raw);
          publish(workspace, rawPath, raw);
        } catch (error) {
          raw = undefined;
          return fail(failureCode(error, "BAD_DOWNLOAD", signal), undefined, failureReason(error));
        }
      }
    } finally {
      if (prepared && checkedPath(workspace, job, "directory") && !readChecked(workspace, join(job, "task.json"), MAX_METADATA_BYTES)) {
        try { rmdirSync(job); } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOTEMPTY") throw error;
        }
      }
    }
    if (!recipe) throw new Error("INVALID_TASK_RECEIPT");
    return await finish(recipe, raw, portablePath(workspace, rawPath), taskId);
  } catch (error) {
    return fail(failureCode(error, recipe ? "PROCESS_FAILED" : "GENERATION_FAILED", signal), raw && portablePath(workspace, rawPath), failureReason(error));
  } finally {
    activeJobs.delete(job);
  }
}
