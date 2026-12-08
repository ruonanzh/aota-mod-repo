import { rmdirSync } from "node:fs";
import { join } from "node:path";
import { loadArkConfig } from "./ark-config-loader.ts";
import { arkImageParameters, requestArkImage } from "./ark-image.ts";
import type { ArkConfig } from "./ark.ts";
import {
  checkedPath, imageUri, MAX_METADATA_BYTES, portablePath, publish, readChecked, reserveJob,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { askAssetPermissionResult, type ConsentDialog } from "./asset-confirmation.ts";

export type { ConsentDialog } from "./asset-confirmation.ts";
export type GenerationReceipt = {
  version: 1;
  region: ArkConfig["region"];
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
export type ArtJobFailure = { code: string; raw?: string; reason?: string };

export function readGenerationReceipt(workspace: string, job: string): object | undefined {
  // A saved PNG can still be processed with the recipe from an older job.
  const legacy = readChecked(workspace, join(job, "task.json"), MAX_METADATA_BYTES);
  const ark = legacy ? undefined : readChecked(workspace, join(job, "request.json"), MAX_METADATA_BYTES);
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

export function failureCode(error: unknown, fallback: string, signal?: AbortSignal): string {
  if (signal?.aborted) return "CANCELLED";
  if (error instanceof Error) {
    const code = error.message.match(/^[A-Z][A-Z0-9_]+(?=:|$)/)?.[0];
    if (code) return code;
  }
  return fallback;
}

type PaidArtJob<T extends GenerationReceipt, R> = {
  pi: ArtSettingsSource;
  ctx: ArtToolContext;
  workspace: string;
  job: string;
  signal?: AbortSignal;
  dialog: ConsentDialog;
  prepare: () => Promise<PreparedArtJob<T>>;
  finish: (recipe: T, input: Buffer, raw: string) => Promise<R>;
  failed: (error: ArtJobFailure) => R;
  failureReason?: (error: unknown) => string | undefined;
};

const activeJobs = new Set<string>();

export async function runPaidArtJob<T extends GenerationReceipt, R>({
  pi, ctx, workspace, job, signal, dialog, prepare, finish, failed, failureReason,
}: PaidArtJob<T, R>): Promise<R> {
  const fail = (code: string, raw?: string, reason?: string) => failed({ code, raw, reason });
  const rawPath = join(job, "raw.png");
  const requestPath = join(job, "request.json");
  const existingOutput = () => fail("OUTPUT_EXISTS",
    checkedPath(workspace, rawPath, "file") ? portablePath(workspace, rawPath) : undefined);
  if (activeJobs.has(job)) return fail("OUTPUT_BUSY");
  if (checkedPath(workspace, job, "directory")) return existingOutput();
  const prepared = await prepare();

  if (activeJobs.has(job)) return fail("OUTPUT_BUSY");
  activeJobs.add(job);
  let reserved = false;
  let savedRequest = false;
  let savedRaw: string | undefined;
  try {
    if (signal?.aborted) return fail("CANCELLED");
    const config = await loadArkConfig(pi);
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
      provider: "ark", operation: "image", model: config.models.image,
    });
    if (consent === "cancelled") return fail("ARK_GENERATION_CANCELLED_BY_PLAYER");
    if (consent !== "confirmed" || signal?.aborted) return fail("ARK_GENERATION_NOT_CONFIRMED");
    for (const { name, bytes } of [...prepared.references, ...(prepared.localFiles ?? [])]) publish(workspace, join(job, name), bytes);
    publish(workspace, requestPath, receipt);
    savedRequest = true;
    const { bytes, image } = await requestArkImage(endpoint, config.apiKey, parameters, references, signal);
    publish(workspace, rawPath, bytes);
    savedRaw = portablePath(workspace, rawPath);
    if (image.width !== size[0] || image.height !== size[1]) return fail("ARK_IMAGE_SIZE_MISMATCH", savedRaw);
    return await finish(settings, bytes, savedRaw);
  } catch (error) {
    return fail(failureCode(error, savedRaw ? "PROCESS_FAILED" : "GENERATION_FAILED", signal), savedRaw, failureReason?.(error));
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
