import { realpathSync } from "node:fs";
import { join } from "node:path";
import { decodePng, encodePng, type PngImage } from "./art-png.ts";
import {
  checkedPath, findBoundMod, getPalette, jobPath, modFile, portablePath, publish, readRequired, reserveJob,
  type ArtToolContext,
} from "./art-tool-files.ts";
import { failureCode } from "./paid-art-job.ts";
import { cleanAlpha, newImage, validateChromaKey, type ArtSize } from "./static-art.ts";
import { buildStaticPosePreview, STATIC_POSE_CANVAS, STATIC_POSE_CHROMA_KEY, STATIC_POSE_SCALE } from "./static-pose-tool.ts";

export const STATIC_POSE_ANCHOR_GUIDE = "reference/animation-templates/gladiator-idle-anchor-1200x840.png";
const pixelCenter = Math.floor(STATIC_POSE_SCALE / 2);
export const STATIC_POSE_TARGET_FOOT = [35 * STATIC_POSE_SCALE + pixelCenter, 39 * STATIC_POSE_SCALE + pixelCenter] as const;

interface AlignmentParams {
  modDir?: string;
  name?: string;
  source?: string;
  palette?: string | readonly string[];
  foot?: ArtSize;
}

export type StaticPoseAlignmentResult = {
  action: "process";
  type: "static_pose";
} & (
  | { ok: true; source: string; raw: string; path: string; preview: string; receipt: string;
      offset: ArtSize; targetFoot: typeof STATIC_POSE_TARGET_FOOT }
  | { ok: false; code: string }
);

function translate(source: PngImage, keyed: PngImage, dx: number, dy: number): PngImage {
  const { width, height, rgba } = source;
  const result = newImage(width, height);
  result.rgba.fill(Buffer.from([255, 0, 255, 255]));
  const left = Math.max(0, -dx);
  const right = Math.min(width, width - dx);
  const lastRow = Math.min(height, height - dy);
  for (let y = Math.max(0, -dy); y < lastRow; y++) {
    const start = y * width;
    const target = (y + dy) * width + left + dx;
    rgba.copy(result.rgba, target * 4, (start + left) * 4, (start + right) * 4);
  }
  // Extend the original matte into exposed margins without copying any subject pixels.
  for (let y = 0; y < height; y++) {
    const sourceY = y - dy;
    const edgeY = Math.min(height - 1, Math.max(0, sourceY));
    for (let x = 0; x < width; x++) {
      const sourceX = x - dx;
      if (sourceY === edgeY && sourceX >= 0 && sourceX < width) continue;
      const edgeX = Math.min(width - 1, Math.max(0, sourceX));
      const edge = (edgeY * width + edgeX) * 4;
      if (keyed.rgba[edge + 3] === 0) rgba.copy(result.rgba, (y * width + x) * 4, edge, edge + 4);
    }
  }
  return result;
}

function wouldClip(image: PngImage, dx: number, dy: number): boolean {
  const { width, height, rgba } = image;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height) continue;
      if (rgba[(y * width + x) * 4 + 3]) return true;
    }
  }
  return false;
}

export async function alignStaticPose(
  ctx: ArtToolContext, params: AlignmentParams, signal?: AbortSignal,
): Promise<StaticPoseAlignmentResult> {
  const action = "process" as const;
  const type = "static_pose" as const;
  const fail = (code: string): StaticPoseAlignmentResult => ({ action, type, ok: false, code });
  if (!params.source) throw new Error("STATIC_POSE_SOURCE_REQUIRED");
  const foot = params.foot;
  if (!foot || foot.length !== 2 || foot.some((point, axis) =>
    !Number.isSafeInteger(point) || point < 0 || point >= STATIC_POSE_CANVAS[axis])) {
    throw new Error("INVALID_STATIC_POSE_FOOT");
  }

  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  const source = modFile(workspace, mod, params.source, ".png");
  const sourceImage = decodePng(readRequired(workspace, source));
  if (sourceImage.width !== STATIC_POSE_CANVAS[0] || sourceImage.height !== STATIC_POSE_CANVAS[1]) {
    return fail("STATIC_POSE_SIZE_MISMATCH");
  }
  const palette = getPalette(workspace, mod, params.palette);
  if (!palette) throw new Error("PALETTE_REQUIRED");
  const { isBackground } = validateChromaKey(STATIC_POSE_CHROMA_KEY, palette);
  const keyed = { ...sourceImage, rgba: Buffer.from(sourceImage.rgba) };
  cleanAlpha(keyed, true, isBackground);
  if (!keyed.rgba[(foot[1] * keyed.width + foot[0]) * 4 + 3]) return fail("STATIC_POSE_FOOT_BACKGROUND");
  const offset: ArtSize = [STATIC_POSE_TARGET_FOOT[0] - foot[0], STATIC_POSE_TARGET_FOOT[1] - foot[1]];
  if (wouldClip(keyed, ...offset)) return fail("STATIC_POSE_ALIGNMENT_CLIPS");

  const job = jobPath(workspace, mod, "static-pose-", params.name);
  if (checkedPath(workspace, job, "directory")) return fail("OUTPUT_EXISTS");
  try {
    signal?.throwIfAborted();
    const aligned = translate(sourceImage, keyed, ...offset);
    const rawBytes = encodePng(aligned);
    const processed = await buildStaticPosePreview(aligned, palette, signal);
    if (!processed) return fail("CHECK_FAILED");
    signal?.throwIfAborted();
    if (!reserveJob(workspace, job)) return fail("OUTPUT_EXISTS");
    const raw = join(job, "aligned.png");
    const path = join(job, "asset.png");
    const preview = join(job, "preview.png");
    const receipt = join(job, "alignment.json");
    const sourcePath = portablePath(workspace, source);
    const record = { source: sourcePath, foot, targetFoot: STATIC_POSE_TARGET_FOOT, offset, guide: STATIC_POSE_ANCHOR_GUIDE };
    publish(workspace, raw, rawBytes);
    publish(workspace, path, processed.png);
    publish(workspace, preview, processed.comparison);
    publish(workspace, receipt, Buffer.from(JSON.stringify(record, null, 2) + "\n"));
    return { action, type, ok: true, source: sourcePath, raw: portablePath(workspace, raw),
      path: portablePath(workspace, path), preview: portablePath(workspace, preview),
      receipt: portablePath(workspace, receipt), offset, targetFoot: STATIC_POSE_TARGET_FOOT };
  } catch (error) {
    return fail(failureCode(error, "PROCESS_FAILED", signal));
  }
}
