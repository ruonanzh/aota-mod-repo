import { createHash } from "node:crypto";
import { realpathSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import type { ArkConfig } from "./ark.ts";
import { decodePng, encodePng, readPngSize, type PngImage } from "./art-png.ts";
import {
  ART_REPOSITORY, checkedPath, findBoundMod, getPalette, imageUri, jobPath, MAX_METADATA_BYTES,
  MAX_REFERENCE_BYTES, modFile, portablePath, publish, readPlayerReference, readRequired, reserveJob,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { loadBattleCatalog } from "./battle-art.ts";
import { alignedBastionFrame, readBattleOriginalSheet } from "./battle-design-card.ts";
import {
  BATTLE_CHROMA_KEY, BATTLE_FRAME_SCALE, BATTLE_FRAME_SIZE, BATTLE_GROUND_ORIGIN, BATTLE_SOURCE_SIZE,
  hasBattleSourceSize, measureBattleFrame, processBattleFrame,
} from "./champion-battle-geometry.ts";
import { failureCode, type ArtJobFailure, type ConsentDialog } from "./paid-art-job.ts";
import { blitNearest, newImage, padComparison, validateChromaKey } from "./static-art.ts";
import { askAssetPermissionResult } from "./tripo.ts";
import { readDownloadBody } from "./tripo-image.ts";

export const STATIC_POSE_REFERENCE = "reference/animation-templates/bastion-idle-1200x1020.png";
const palettePlaceholder = "<palette_colors>";
export const SINGLE_BATTLE_CLIPS = ["dash_forward", "mitigate_forward", "damage_forward", "dead_forward"] as const;
type SingleBattleClip = typeof SINGLE_BATTLE_CLIPS[number];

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

type PoseFiles = { path: string; raw: string; preview: string; receipt: string; size: typeof BATTLE_FRAME_SIZE };
type Failure = { ok: false } & ArtJobFailure;
type Outcome<T> = ({ ok: true } & T) | Failure;

export type StaticPoseResult = { action: "generate"; type: "static_pose" } & Outcome<PoseFiles & { reference: string }>;

interface SingleBattleFrameParams extends Pick<StaticPoseParams, "modDir" | "name" | "palette" | "prompt"> {
  clip: SingleBattleClip;
  firstFrame?: string;
  source?: string;
}

export type SingleBattleFrameResult = {
  action: "generate" | "process";
  type: "single_battle_frame";
  clip: SingleBattleClip;
} & Outcome<PoseFiles & { firstFrame: string }>;

type StaticPoseCheckParams = Pick<StaticPoseParams, "modDir" | "palette"> & { source?: string };
type PoseCheckResult = {
  action: "check";
  source: string;
  groundOrigin: typeof BATTLE_GROUND_ORIGIN;
  check: ReturnType<typeof measureBattleFrame>;
} & ({ ok: true } | { ok: false; code: "CHECK_FAILED" });

export type StaticPoseCheckResult = PoseCheckResult & { type: "static_pose" };
export type SingleBattleFrameCheckResult = PoseCheckResult & { type: "single_battle_frame"; clip: SingleBattleClip };

function checkPose(ctx: ArtToolContext, params: StaticPoseCheckParams, input: string): PoseCheckResult {
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  const palette = getPalette(workspace, mod, params.palette);
  if (!palette) throw new Error("PALETTE_REQUIRED");
  const source = modFile(workspace, mod, input, ".png");
  const image = decodePng(readRequired(workspace, source));
  const check = measureBattleFrame(image, palette);
  const result = { action: "check" as const,
    source: portablePath(workspace, source), groundOrigin: BATTLE_GROUND_ORIGIN, check };
  return check.ok ? { ...result, ok: true } : { ...result, ok: false, code: "CHECK_FAILED" };
}

export async function checkStaticPose(ctx: ArtToolContext, params: StaticPoseCheckParams): Promise<StaticPoseCheckResult> {
  if (!params.source) throw new Error("STATIC_POSE_SOURCE_REQUIRED");
  return { ...checkPose(ctx, params, params.source), type: "static_pose" };
}

export async function checkSingleBattleFrame(ctx: ArtToolContext, params: SingleBattleFrameParams): Promise<SingleBattleFrameCheckResult> {
  if (!params.source) throw new Error("BATTLE_FRAME_SOURCE_REQUIRED");
  return { ...checkPose(ctx, params, params.source), type: "single_battle_frame", clip: params.clip };
}

async function readStaticPoseReference() {
  const reference = readRequired(ART_REPOSITORY, join(ART_REPOSITORY, STATIC_POSE_REFERENCE), MAX_REFERENCE_BYTES);
  const { templates: { bastion } } = await loadBattleCatalog(ART_REPOSITORY);
  const source = readBattleOriginalSheet(ART_REPOSITORY, "bastion");
  if (!bastion || !source || !hasBattleSourceSize(readPngSize(reference))) throw new Error("INVALID_STATIC_POSE_REFERENCE");

  const { slot } = bastion.clips.idle_forward.frames[0];
  const comparison = alignedBastionFrame(decodePng(source), bastion, slot);
  const expected = newImage(...BATTLE_SOURCE_SIZE);
  blitNearest(expected, comparison, 0, 0, BATTLE_FRAME_SCALE);
  if (!decodePng(reference).rgba.equals(expected.rgba)) throw new Error("INVALID_STATIC_POSE_REFERENCE");
  return { reference, comparison: encodePng(comparison) };
}

async function downscalePose(image: PngImage, palette: readonly string[], signal?: AbortSignal) {
  const pose = await processBattleFrame(image, palette, signal);
  if (!measureBattleFrame(pose, palette).ok) throw new Error("CHECK_FAILED");
  return encodePng(pose);
}

function writePose(workspace: string, job: string, png: Buffer, comparison: Buffer, raw: string, receipt: string): PoseFiles {
  const path = join(job, "asset.png");
  const preview = join(job, "preview.png");
  const sideBySide = padComparison(png, comparison, 4);
  publish(workspace, path, png);
  publish(workspace, preview, sideBySide);
  return { path: portablePath(workspace, path), preview: portablePath(workspace, preview), raw,
    receipt: portablePath(workspace, receipt), size: BATTLE_FRAME_SIZE };
}

function requirePrompt(prompt: string | undefined): string {
  if (!prompt?.trim() || Buffer.byteLength(prompt) > MAX_METADATA_BYTES / 2) throw new Error("INVALID_PROMPT");
  return prompt;
}

function buildPrompt(input: string | undefined, palette: readonly string[]) {
  const prompt = requirePrompt(input);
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

function fail(code: string, raw?: string): Failure {
  return { ok: false, code, raw };
}

function writeReceipt(workspace: string, path: string, data: object) {
  const bytes = Buffer.from(JSON.stringify(data, null, 2) + "\n");
  if (bytes.length > MAX_METADATA_BYTES) throw new Error("METADATA_TOO_LARGE");
  publish(workspace, path, bytes);
}

interface PoseRequest {
  workspace: string;
  job: string;
  prompt: string;
  palette: readonly string[];
  references: ReadonlyArray<{ path: string; bytes: Buffer }>;
  clip?: SingleBattleClip;
  firstFrameSha256?: string;
}

async function generatePose(
  pi: ArtSettingsSource, ctx: ArtToolContext, input: PoseRequest, signal: AbortSignal | undefined,
  dialog: ConsentDialog, dependencies: Dependencies,
): Promise<Outcome<{ raw: string; image: PngImage; receipt: string }>> {
  if (signal?.aborted) return fail("CANCELLED");
  const { workspace, job, prompt, palette, references, clip, firstFrameSha256 } = input;
  const getConfig = dependencies.getConfig ?? (await import("./ark.ts")).getArkConfig;
  let config: Readonly<ArkConfig>;
  try {
    config = getConfig(pi);
  } catch (error) {
    return fail(failureCode(error, "ARK_CONFIG_INVALID"));
  }
  if (!reserveJob(workspace, job)) return fail("OUTPUT_EXISTS");
  const receipt = join(job, "request.json");
  const rawPath = join(job, "raw.png");
  let submitted = false;
  try {
    const consent = await askAssetPermissionResult(ctx, config, { ...dialog, signal }, {
      provider: "ark", operation: "image", referenceImageCount: references.length,
    });
    if (signal?.aborted) return fail("CANCELLED");
    if (consent === "cancelled") return fail("ARK_GENERATION_CANCELLED_BY_PLAYER");
    if (consent !== "confirmed") return fail("ARK_GENERATION_NOT_CONFIRMED");
    const endpoint = config.baseUrl + "/images/generations";
    const generation = {
      model: config.models.image,
      prompt,
      size: BATTLE_SOURCE_SIZE.join("x"),
      output_format: "png",
      response_format: "b64_json",
      background: "opaque",
      watermark: false,
    };
    writeReceipt(workspace, receipt, { ...generation, endpoint, region: config.region, billing: config.billing,
      clip, references: references.map(reference => reference.path), palette, firstFrameSha256 });
    submitted = true;

    const response = await requestPose(
      endpoint, config.apiKey, { ...generation, image: references.map(reference => imageUri(reference.bytes)) },
      dependencies.fetch ?? fetch, signal,
    );
    publish(workspace, rawPath, response.bytes);
    return { ok: true, raw: portablePath(workspace, rawPath), image: response.image, receipt };
  } catch (error) {
    return fail(failureCode(error, "GENERATION_FAILED", signal));
  } finally {
    if (!submitted) {
      try { rmdirSync(job); } catch (error) {
        if (!["ENOENT", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      }
    }
  }
}

export async function runStaticPoseTool(
  pi: ArtSettingsSource, ctx: ArtToolContext, params: StaticPoseParams, signal: AbortSignal | undefined,
  dialog: ConsentDialog, dependencies: Dependencies = {},
): Promise<StaticPoseResult> {
  const base = { action: "generate", type: "static_pose" } as const;
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  const job = jobPath(workspace, mod, "static-pose-", params.name);
  if (checkedPath(workspace, job, "directory")) return { ...base, ...fail("OUTPUT_EXISTS") };
  const concept = readPlayerReference(workspace, mod, params.playerRef);
  if (!concept || !params.playerRef) throw new Error("STATIC_POSE_CONCEPT_REQUIRED");
  const palette = getPalette(workspace, mod, params.palette);
  if (!palette) throw new Error("PALETTE_REQUIRED");
  validateChromaKey(BATTLE_CHROMA_KEY, palette);
  const prompt = buildPrompt(params.prompt, palette);
  const { reference, comparison } = await readStaticPoseReference();
  const references = [{ path: STATIC_POSE_REFERENCE, bytes: reference }, { path: params.playerRef, bytes: concept.bytes }];
  const generated = await generatePose(pi, ctx, { workspace, job, prompt, palette, references }, signal, dialog, dependencies);
  if (!generated.ok) return { ...base, ...generated };
  const { raw, receipt, image } = generated;
  if (!hasBattleSourceSize(image)) return { ...base, ...fail("STATIC_POSE_SIZE_MISMATCH", raw) };
  try {
    const png = await downscalePose(image, palette, signal);
    const files = writePose(workspace, job, png, comparison, raw, receipt);
    return { ...base, ok: true, ...files, reference: STATIC_POSE_REFERENCE };
  } catch (error) {
    return { ...base, ...fail(failureCode(error, "PROCESS_FAILED", signal), raw) };
  }
}

export async function runSingleBattleFrameTool(
  pi: ArtSettingsSource, ctx: ArtToolContext, params: SingleBattleFrameParams & { action: "generate" | "process" },
  signal: AbortSignal | undefined, dialog: ConsentDialog,
): Promise<SingleBattleFrameResult> {
  const { action, clip } = params;
  const base = { action, type: "single_battle_frame", clip } as const;
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  const job = jobPath(workspace, mod, "single-battle-frame-", params.name);
  if (checkedPath(workspace, job, "directory")) return { ...base, ...fail("OUTPUT_EXISTS") };
  if (!params.firstFrame) throw new Error("BATTLE_FRAME_FIRST_FRAME_REQUIRED");
  const firstPath = modFile(workspace, mod, params.firstFrame, ".png");
  const firstFrame = portablePath(workspace, firstPath);
  const referenceBytes = readRequired(workspace, firstPath, MAX_REFERENCE_BYTES);
  const firstFrameSha256 = createHash("sha256").update(referenceBytes).digest("hex");
  let startingImage: PngImage;
  try {
    if (!hasBattleSourceSize(readPngSize(referenceBytes))) throw new Error("BATTLE_FRAME_SIZE_MISMATCH");
    startingImage = decodePng(referenceBytes);
  } catch (cause) {
    throw new Error("INVALID_BATTLE_FRAME_FIRST_FRAME", { cause });
  }
  const palette = getPalette(workspace, mod, params.palette);
  if (!palette) throw new Error("PALETTE_REQUIRED");
  validateChromaKey(BATTLE_CHROMA_KEY, palette);
  if (signal?.aborted) return { ...base, ...fail("CANCELLED") };
  let comparison: Buffer;
  try {
    comparison = await downscalePose(startingImage, palette, signal);
  } catch (error) {
    const code = failureCode(error, "PROCESS_FAILED", signal);
    if (code === "CANCELLED") return { ...base, ...fail(code) };
    if (code === "CHECK_FAILED") throw new Error("INVALID_BATTLE_FRAME_FIRST_FRAME");
    return { ...base, ...fail(code) };
  }

  let raw: string;
  let image: PngImage;
  let receipt: string;
  if (action === "generate") {
    const prompt = requirePrompt(params.prompt);
    const references = [{ path: firstFrame, bytes: referenceBytes }];
    const generated = await generatePose(pi, ctx, { workspace, job, prompt, palette, references, clip, firstFrameSha256 }, signal, dialog, {});
    if (!generated.ok) return { ...base, ...generated };
    ({ raw, image, receipt } = generated);
  } else {
    if (!params.source) throw new Error("BATTLE_FRAME_SOURCE_REQUIRED");
    const source = modFile(workspace, mod, params.source, ".png");
    raw = portablePath(workspace, source);
    image = decodePng(readRequired(workspace, source));
    receipt = join(job, "process.json");
  }

  if (!hasBattleSourceSize(image)) return { ...base, ...fail("BATTLE_FRAME_SIZE_MISMATCH", raw) };
  try {
    const png = await downscalePose(image, palette, signal);
    if (action === "process") {
      if (!reserveJob(workspace, job)) return { ...base, ...fail("OUTPUT_EXISTS", raw) };
      writeReceipt(workspace, receipt, { ...base, firstFrame, firstFrameSha256, source: raw, palette });
    }
    const files = writePose(workspace, job, png, comparison, raw, receipt);
    return { ...base, ok: true, ...files, firstFrame };
  } catch (error) {
    return { ...base, ...fail(failureCode(error, "PROCESS_FAILED", signal), raw) };
  }
}
