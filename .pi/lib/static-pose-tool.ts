import { realpathSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import type { ArkConfig } from "./ark.ts";
import { decodePng, encodePng } from "./art-png.ts";
import {
  ART_REPOSITORY, checkedPath, findBoundMod, getPalette, imageUri, jobPath, MAX_METADATA_BYTES,
  MAX_REFERENCE_BYTES, portablePath, publish, readPlayerReference, readRequired, reserveJob,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { unfakePixels } from "./art-unfake.ts";
import { failureCode, type ArtJobFailure, type ConsentDialog } from "./paid-art-job.ts";
import { cleanAlpha, padComparison, validateChromaKey } from "./static-art.ts";
import { askAssetPermissionResult } from "./tripo.ts";
import { readDownloadBody } from "./tripo-image.ts";

export const STATIC_POSE_REFERENCE = "reference/animation-templates/gladiator-idle-1200x840.png";
const frameSize = [80, 56] as const;
const scale = 15;
const canvasSize = [frameSize[0] * scale, frameSize[1] * scale] as const;
const chromaKey = "#ff00ff";
const palettePlaceholder = "<palette_colors>";

interface StaticPoseParams {
  modDir?: string;
  name?: string;
  playerRef?: string;
  palette?: string | readonly string[];
  prompt?: string;
}

interface Dependencies {
  getConfig?: (pi: ArtSettingsSource) => Readonly<ArkConfig>;
  fetch?: typeof fetch;
}

export type StaticPoseResult = { action: "generate"; type: "static_pose" } & (
  | { ok: true; path: string; raw: string; preview: string; receipt: string; reference: string; size: readonly [80, 56] }
  | ({ ok: false } & ArtJobFailure)
);

function buildPrompt(prompt: string | undefined, palette: readonly string[]) {
  if (!prompt?.trim() || Buffer.byteLength(prompt) > MAX_METADATA_BYTES / 2) throw new Error("INVALID_PROMPT");
  if (prompt.split(palettePlaceholder).length !== 2) throw new Error("INVALID_PALETTE_PROMPT");
  return prompt.trim().replace(palettePlaceholder, palette.join(", "));
}

async function requestPose(
  endpoint: string, apiKey: string, body: object, fetchImage: typeof fetch, signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(180_000);
  const response = await fetchImage(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw new Error("ARK_IMAGE_REQUEST_FAILED");
  }
  try {
    const payload = JSON.parse((await readDownloadBody(response, 32 * 1024 * 1024, null)).toString("utf8"));
    const images = payload?.data;
    if (!Array.isArray(images) || images.length !== 1 || typeof images[0]?.b64_json !== "string") {
      throw new Error("BAD_ARK_IMAGE");
    }
    const bytes = Buffer.from(images[0].b64_json, "base64");
    return { bytes, image: decodePng(bytes) };
  } catch {
    throw new Error("BAD_ARK_IMAGE");
  }
}

export async function runStaticPoseTool(
  pi: ArtSettingsSource, ctx: ArtToolContext, params: StaticPoseParams, signal: AbortSignal | undefined,
  dialog: ConsentDialog, dependencies: Dependencies = {},
): Promise<StaticPoseResult> {
  const action = "generate" as const;
  const type = "static_pose" as const;
  const fail = (code: string, raw?: string): StaticPoseResult => ({ action, type, ok: false, code, raw });
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  const job = jobPath(workspace, mod, "static-pose-", params.name);
  if (checkedPath(workspace, job, "directory")) return fail("OUTPUT_EXISTS");
  const concept = readPlayerReference(workspace, mod, params.playerRef);
  if (!concept) throw new Error("STATIC_POSE_CONCEPT_REQUIRED");
  const palette = getPalette(workspace, mod, params.palette);
  if (!palette) throw new Error("PALETTE_REQUIRED");
  const { isBackground } = validateChromaKey(chromaKey, palette);
  const prompt = buildPrompt(params.prompt, palette);
  const reference = readRequired(ART_REPOSITORY, join(ART_REPOSITORY, STATIC_POSE_REFERENCE), MAX_REFERENCE_BYTES);
  if (signal?.aborted) return fail("CANCELLED");

  const getConfig = dependencies.getConfig ?? (await import("./ark.ts")).getArkConfig;
  let config: Readonly<ArkConfig>;
  try {
    config = getConfig(pi);
  } catch (error) {
    return fail(failureCode(error, "ARK_CONFIG_INVALID"));
  }
  if (!reserveJob(workspace, job)) return fail("OUTPUT_EXISTS");
  const receiptPath = join(job, "request.json");
  const rawPath = join(job, "raw.png");
  let submitted = false;
  let raw: string | undefined;
  try {
    const consent = await askAssetPermissionResult(ctx, config, { ...dialog, signal });
    if (signal?.aborted) return fail("CANCELLED");
    if (consent !== "confirmed") return fail("CREDIT_DECLINED");
    const endpoint = config.baseUrl + "/images/generations";
    const generation = {
      model: config.models.image,
      prompt,
      size: canvasSize.join("x"),
      output_format: "png",
      response_format: "b64_json",
      background: "opaque",
      watermark: false,
    };
    const receipt = { ...generation, endpoint, region: config.region, billing: config.billing,
      references: [STATIC_POSE_REFERENCE, params.playerRef], palette };
    const bytes = Buffer.from(JSON.stringify(receipt, null, 2) + "\n");
    if (bytes.length > MAX_METADATA_BYTES) throw new Error("METADATA_TOO_LARGE");
    publish(workspace, receiptPath, bytes);
    submitted = true;

    const response = await requestPose(
      endpoint, config.apiKey, { ...generation, image: [imageUri(reference), imageUri(concept.bytes)] },
      dependencies.fetch ?? fetch, signal,
    );
    publish(workspace, rawPath, response.bytes);
    raw = portablePath(workspace, rawPath);
    if (response.image.width !== canvasSize[0] || response.image.height !== canvasSize[1]) {
      return fail("STATIC_POSE_SIZE_MISMATCH", raw);
    }
    cleanAlpha(response.image, true, isBackground);
    const image = await unfakePixels(response.image, scale, palette, signal);
    cleanAlpha(image, true);
    const colors = new Set(palette);
    let visible = 0;
    for (let offset = 0; offset < image.rgba.length; offset += 4) {
      if (!image.rgba[offset + 3]) continue;
      visible++;
      if (!colors.has("#" + image.rgba.subarray(offset, offset + 3).toString("hex"))) {
        return fail("CHECK_FAILED", raw);
      }
    }
    if (image.width !== frameSize[0] || image.height !== frameSize[1] ||
        visible === 0 || visible === image.width * image.height) return fail("CHECK_FAILED", raw);

    const original = await unfakePixels(decodePng(reference), scale, undefined, signal);
    const path = join(job, "asset.png");
    const preview = join(job, "preview.png");
    const png = encodePng(image);
    publish(workspace, path, png);
    publish(workspace, preview, padComparison(png, encodePng(original), 4));
    return { action, type, ok: true, path: portablePath(workspace, path), raw,
      preview: portablePath(workspace, preview), receipt: portablePath(workspace, receiptPath),
      reference: STATIC_POSE_REFERENCE, size: frameSize };
  } catch (error) {
    return fail(failureCode(error, raw ? "PROCESS_FAILED" : "GENERATION_FAILED", signal), raw);
  } finally {
    if (!submitted) {
      try { rmdirSync(job); } catch (error) {
        if (!["ENOENT", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      }
    }
  }
}
