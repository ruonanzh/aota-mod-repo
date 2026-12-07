import { realpathSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import type { ArkConfig } from "./ark.ts";
import { decodePng, encodePng, type PngImage } from "./art-png.ts";
import {
  ART_REPOSITORY, checkedPath, findBoundMod, getPalette, imageUri, jobPath, MAX_METADATA_BYTES,
  MAX_REFERENCE_BYTES, modFile, portablePath, publish, readPlayerReference, readRequired, reserveJob,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { unfakePixels } from "./art-unfake.ts";
import { loadBattleCatalog } from "./battle-art.ts";
import { failureCode, type ArtJobFailure, type ConsentDialog } from "./paid-art-job.ts";
import { cleanAlpha, cropPixels, padComparison, validateChromaKey, type ArtCrop, type ArtSize } from "./static-art.ts";
import { askAssetPermissionResult } from "./tripo.ts";
import { readDownloadBody } from "./tripo-image.ts";

export const STATIC_POSE_REFERENCE = "reference/animation-templates/bastion-idle-1200x1020.png";
const frameSize = [80, 56] as const;
const STATIC_POSE_SCALE = 15;
const topPadding = 180;
const crop: ArtCrop = [0, topPadding, frameSize[0] * STATIC_POSE_SCALE, frameSize[1] * STATIC_POSE_SCALE];
const STATIC_POSE_CANVAS = [crop[2], crop[3] + topPadding] as const;
const STATIC_POSE_CHROMA_KEY = "#ff00ff";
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

function measurePose(image: PngImage, palette: readonly string[]) {
  const { width, height, rgba } = image;
  const size: ArtSize = [width, height];
  const alpha = { opaque: 0, transparent: 0, partial: 0 };
  const allowed = new Set(palette.map(color => Number.parseInt(color.slice(1), 16)));
  let paletteMismatches = 0;
  let left = width, top = height, right = -1, bottom = -1;
  for (let i = 0; i < rgba.length; i += 4) {
    const opacity = rgba[i + 3];
    if (opacity === 0) {
      alpha.transparent++;
      continue;
    }
    if (opacity === 255) alpha.opaque++;
    else alpha.partial++;
    if (!allowed.has(rgba.readUIntBE(i, 3))) paletteMismatches++;
    const x = (i / 4) % width;
    const y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  const bounds: ArtCrop | null = right < 0 ? null : [left, top, right - left + 1, bottom - top + 1];
  const issues = [];
  if (width !== frameSize[0] || height !== frameSize[1]) issues.push("size");
  if (!bounds) issues.push("empty");
  if (!alpha.transparent) issues.push("background");
  if (alpha.partial) issues.push("partial_alpha");
  if (paletteMismatches) issues.push("palette");
  return { ok: issues.length === 0, size, alpha, paletteMismatches, bounds, issues };
}

type StaticPoseCheckParams = Pick<StaticPoseParams, "modDir" | "palette"> & { source?: string };
export type StaticPoseCheckResult = {
  action: "check";
  type: "static_pose";
  source: string;
  groundOrigin: ArtSize;
  check: ReturnType<typeof measurePose>;
} & ({ ok: true } | { ok: false; code: "CHECK_FAILED" });

async function staticPoseGroundOrigin(): Promise<ArtSize> {
  const { templates } = await loadBattleCatalog(ART_REPOSITORY);
  const gladiator = templates.gladiator;
  if (!gladiator) throw new Error("INVALID_STATIC_POSE_REFERENCE");
  return gladiator.ground_origin;
}

export async function checkStaticPose(ctx: ArtToolContext, params: StaticPoseCheckParams): Promise<StaticPoseCheckResult> {
  if (!params.source) throw new Error("STATIC_POSE_SOURCE_REQUIRED");
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  const palette = getPalette(workspace, mod, params.palette);
  if (!palette) throw new Error("PALETTE_REQUIRED");
  const source = modFile(workspace, mod, params.source, ".png");
  const image = decodePng(readRequired(workspace, source));
  const check = measurePose(image, palette);
  const result = { action: "check" as const, type: "static_pose" as const,
    source: portablePath(workspace, source), groundOrigin: await staticPoseGroundOrigin(), check };
  return check.ok ? { ...result, ok: true } : { ...result, ok: false, code: "CHECK_FAILED" };
}

async function buildStaticPosePreview(image: PngImage, palette: readonly string[], signal?: AbortSignal) {
  const { isBackground } = validateChromaKey(STATIC_POSE_CHROMA_KEY, palette);
  cleanAlpha(image, true, isBackground);
  for (let i = 3; i < topPadding * image.width * 4; i += 4) {
    if (image.rgba[i]) throw new Error("STATIC_POSE_CROP_CLIPS");
  }
  const pose = await unfakePixels(cropPixels(image, crop), STATIC_POSE_SCALE, palette, signal);
  cleanAlpha(pose, true);
  if (!measurePose(pose, palette).ok) return undefined;

  const reference = readRequired(ART_REPOSITORY, join(ART_REPOSITORY, STATIC_POSE_REFERENCE), MAX_REFERENCE_BYTES);
  const original = await unfakePixels(cropPixels(decodePng(reference), crop), STATIC_POSE_SCALE, undefined, signal);
  const png = encodePng(pose);
  return { png, comparison: padComparison(png, encodePng(original), 4) };
}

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
  validateChromaKey(STATIC_POSE_CHROMA_KEY, palette);
  const prompt = buildPrompt(params.prompt, palette);
  const reference = readRequired(ART_REPOSITORY, join(ART_REPOSITORY, STATIC_POSE_REFERENCE), MAX_REFERENCE_BYTES);
  const referenceImages = [reference, concept.bytes];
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
    const consent = await askAssetPermissionResult(ctx, config, { ...dialog, signal }, {
      provider: "ark", operation: "image", referenceImageCount: referenceImages.length,
    });
    if (signal?.aborted) return fail("CANCELLED");
    if (consent === "cancelled") return fail("ARK_GENERATION_CANCELLED_BY_PLAYER");
    if (consent !== "confirmed") return fail("ARK_GENERATION_NOT_CONFIRMED");
    const endpoint = config.baseUrl + "/images/generations";
    const generation = {
      model: config.models.image,
      prompt,
      size: STATIC_POSE_CANVAS.join("x"),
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
      endpoint, config.apiKey, { ...generation, image: referenceImages.map(imageUri) },
      dependencies.fetch ?? fetch, signal,
    );
    publish(workspace, rawPath, response.bytes);
    raw = portablePath(workspace, rawPath);
    if (response.image.width !== STATIC_POSE_CANVAS[0] || response.image.height !== STATIC_POSE_CANVAS[1]) {
      return fail("STATIC_POSE_SIZE_MISMATCH", raw);
    }
    const processed = await buildStaticPosePreview(response.image, palette, signal);
    if (!processed) return fail("CHECK_FAILED", raw);
    const path = join(job, "asset.png");
    const preview = join(job, "preview.png");
    publish(workspace, path, processed.png);
    publish(workspace, preview, processed.comparison);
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
