import { rmdirSync } from "node:fs";
import { join } from "node:path";
import { arkImageParameters, requestArkImage } from "./ark-image.ts";
import { decodePng } from "./art-png.ts";
import {
  checkedPath, imageUri, MAX_METADATA_BYTES, portablePath, publish, readChecked, reserveJob,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { getMeshyConfig, type MeshySettings } from "./meshy.ts";
import { MeshyImageError, requestMeshyImage, validMeshyTaskId } from "./meshy-image.ts";
import { askAssetPermissionResult } from "./tripo.ts";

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
  canvas: readonly [number, number];
  references: ReadonlyArray<{ name: string; bytes: Buffer }>;
  localFiles?: ReadonlyArray<{ name: string; bytes: Buffer }>;
};
export type ArtJobFailure = { code: string; taskId?: string; raw?: string; reason?: string };

export function readGenerationReceipt(workspace: string, job: string, allowArk = false): object | undefined {
  const legacy = readChecked(workspace, join(job, "task.json"), MAX_METADATA_BYTES);
  const ark = !legacy && allowArk ? readChecked(workspace, join(job, "request.json"), MAX_METADATA_BYTES) : undefined;
  const data = legacy ?? ark;
  if (!data) return undefined;
  const payload = JSON.parse(data.toString("utf8"));
  if (ark && payload?.provider !== "ark") throw new Error("INVALID_TASK_RECEIPT");
  const saved = (ark ? payload.recipe : payload) as Partial<GenerationReceipt> | null | undefined;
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

/** Submit new images with Ark or retrieve an existing Meshy task. */
export async function runPaidArtJob<T extends GenerationReceipt, R>({
  pi, ctx, workspace, job, taskId, signal, dialog, prepare, restore, finish, failed, failureReason = meshFailureReason,
}: PaidArtJob<T, R>): Promise<R> {
  if (taskId !== undefined && !validMeshyTaskId(taskId)) throw new Error("INVALID_TASK_ID");
  const fail = (code: string, raw?: string, reason?: string) => failed({ code, taskId, raw, reason });
  const existingOutput = () => {
    taskId = readTaskId(workspace, job);
    const raw = join(job, "raw.png");
    return fail(taskId ? "EXISTING_TASK" : "OUTPUT_EXISTS", checkedPath(workspace, raw, "file") ? portablePath(workspace, raw) : undefined);
  };
  if (activeJobs.has(job)) return fail("OUTPUT_BUSY");
  if (!taskId && checkedPath(workspace, job, "directory")) return existingOutput();
  const recipe = taskId ? restore() : undefined;
  if (taskId && !recipe) return fail("MISSING_TASK_RECEIPT");
  const prior = taskId && readTaskId(workspace, job);
  if (prior && prior !== taskId) throw new Error("TASK_MISMATCH");
  const prepared = taskId ? undefined : await prepare();

  if (activeJobs.has(job)) return fail("OUTPUT_BUSY");
  activeJobs.add(job);
  const rawPath = join(job, "raw.png");
  const requestPath = join(job, "request.json");
  let reserved = false;
  let savedRequest = false;
  let savedRaw: string | undefined;
  try {
    if (signal?.aborted) return fail("CANCELLED");
    if (prepared) {
      const { getArkConfig } = await import("./ark.ts");
      const config = getArkConfig(pi);
      const settings = prepared.receipt(config.region);
      const [width, height] = prepared.canvas;
      // Keep every template coordinate integral while meeting Seedream's minimum pixel count.
      const scale = Math.ceil(Math.sqrt(921_600 / (width * height)));
      const size = [width * scale, height * scale] as const;
      const parameters = arkImageParameters(config, settings.prompt, size, settings.background);
      const references = prepared.references.map(file => imageUri(file.bytes));
      const endpoint = config.baseUrl + "/images/generations";
      const receipt = Buffer.from(JSON.stringify({
        provider: "ark", region: config.region, billing: config.billing, endpoint, ...parameters,
        references: prepared.references.map(file => file.name), recipe: settings,
      }, null, 2) + "\n");
      if (receipt.length > MAX_METADATA_BYTES) throw new Error("METADATA_TOO_LARGE");
      reserved = reserveJob(workspace, job);
      if (!reserved) return existingOutput();
      const consent = await askAssetPermissionResult(ctx, config, { ...dialog, signal }, {
        provider: "ark", operation: "image", referenceImageCount: references.length,
      });
      if (signal?.aborted) return fail("CANCELLED");
      if (consent === "cancelled") return fail("ARK_GENERATION_CANCELLED_BY_PLAYER");
      if (consent !== "confirmed") return fail("ARK_GENERATION_NOT_CONFIRMED");
      for (const { name, bytes } of [...prepared.references, ...(prepared.localFiles ?? [])]) publish(workspace, join(job, name), bytes);
      publish(workspace, requestPath, receipt);
      savedRequest = true;
      const { bytes, image } = await requestArkImage(endpoint, config.apiKey, parameters, references, signal);
      publish(workspace, rawPath, bytes);
      savedRaw = portablePath(workspace, rawPath);
      if (image.width !== size[0] || image.height !== size[1]) return fail("ARK_IMAGE_SIZE_MISMATCH", savedRaw);
      return await finish(settings, bytes, savedRaw);
    }

    if (!recipe || !taskId) throw new Error("INVALID_TASK_RECEIPT");
    let raw = prior ? readChecked(workspace, rawPath) : undefined;
    if (!raw) {
      const config = await getMeshyConfig(pi, ctx);
      if (recipe.region !== config.region) return fail("TASK_REGION_MISMATCH");
      raw = await requestMeshyImage({
        baseUrl: config.baseUrl, apiKey: config.apiKey, taskId, signal,
        recordTask: async id => {
          if (!prior) publish(workspace, join(job, "task-id.txt"), Buffer.from(`${id}\n`));
        },
      });
      try {
        decodePng(raw);
        publish(workspace, rawPath, raw);
      } catch (error) {
        return fail(failureCode(error, "BAD_DOWNLOAD", signal), undefined, failureReason(error));
      }
    }
    savedRaw = portablePath(workspace, rawPath);
    return await finish(recipe, raw, savedRaw, taskId);
  } catch (error) {
    return fail(failureCode(error, savedRaw ? "PROCESS_FAILED" : "GENERATION_FAILED", signal), savedRaw, failureReason(error));
  } finally {
    activeJobs.delete(job);
    if (reserved && !savedRequest) {
      try {
        if (checkedPath(workspace, job, "directory")) rmdirSync(job);
      } catch (error) {
        // The player may move the preview or replace a path during confirmation.
        if (failureCode(error, "CLEANUP_FAILED") !== "INVALID_PATH" &&
          !["ENOENT", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      }
    }
  }
}
