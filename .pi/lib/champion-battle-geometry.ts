import type { PngImage, PngSize } from "./art-png.ts";
import { unfakePixels } from "./art-unfake.ts";
import { cleanAlpha, validateChromaKey, type ArtCrop, type ArtSize } from "./static-art.ts";

export const BATTLE_FRAME_SIZE = [80, 68] as const;
export const BATTLE_GROUND_ORIGIN = [38, 50] as const;
export const BATTLE_SPRITE_OFFSET = [
  BATTLE_FRAME_SIZE[0] / 2 - BATTLE_GROUND_ORIGIN[0],
  BATTLE_FRAME_SIZE[1] / 2 - BATTLE_GROUND_ORIGIN[1],
] as const;
export const BATTLE_FRAME_SCALE = 15;
export const BATTLE_SOURCE_SIZE = [BATTLE_FRAME_SIZE[0] * BATTLE_FRAME_SCALE, BATTLE_FRAME_SIZE[1] * BATTLE_FRAME_SCALE] as const;
export const BATTLE_CHROMA_KEY = "#ff00ff";
export const VIDEO_FRAME_COUNT = 8;
export const BATTLE_VIDEO_PLAYBACK_FPS = 8;
export const BATTLE_VIDEO_ATLAS_SIZE = [BATTLE_FRAME_SIZE[0] * VIDEO_FRAME_COUNT, BATTLE_FRAME_SIZE[1]] as const;

// These orders define the packed atlas slots.
export const BATTLE_VIDEO_CLIPS = ["idle_forward", "cast_forward", "release_forward"] as const;
export const BATTLE_SINGLE_CLIPS = ["dash_forward", "damage_forward", "mitigate_forward", "dead_forward"] as const;

// The tools and review cards present the same clips in their established order.
const [idle, cast, release] = BATTLE_VIDEO_CLIPS;
const [dash, damage, mitigate, dead] = BATTLE_SINGLE_CLIPS;
export const VIDEO_CLIPS = [idle, release, cast] as const;
export const SINGLE_BATTLE_CLIPS = [dash, mitigate, damage, dead] as const;

export function isBattleVideoReleaseIndex(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < VIDEO_FRAME_COUNT;
}

export function hasBattleSourceSize({ width, height }: PngSize): boolean {
  return width === BATTLE_SOURCE_SIZE[0] && height === BATTLE_SOURCE_SIZE[1];
}

export function measureBattleFrame(image: PngImage, palette?: readonly string[]) {
  const { width, height, rgba } = image;
  const size: ArtSize = [width, height];
  const alpha = { opaque: 0, transparent: 0, partial: 0 };
  const allowed = palette && new Set(palette.map(color => Number.parseInt(color.slice(1), 16)));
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
    if (allowed && !allowed.has(rgba.readUIntBE(i, 3))) paletteMismatches++;
    const x = (i / 4) % width;
    const y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  const bounds: ArtCrop | null = right < 0 ? null : [left, top, right - left + 1, bottom - top + 1];
  const issues = [];
  if (width !== BATTLE_FRAME_SIZE[0] || height !== BATTLE_FRAME_SIZE[1]) issues.push("size");
  if (!bounds) issues.push("empty");
  if (!alpha.transparent) issues.push("background");
  if (alpha.partial) issues.push("partial_alpha");
  if (paletteMismatches) issues.push("palette");
  return { ok: issues.length === 0, size, alpha, paletteMismatches, bounds, issues };
}

export async function processBattleFrame(
  image: PngImage, palette: readonly string[], signal?: AbortSignal,
): Promise<PngImage> {
  signal?.throwIfAborted();
  if (!hasBattleSourceSize(image)) throw new Error("BATTLE_FRAME_SIZE_MISMATCH");
  const { isBackground } = validateChromaKey(BATTLE_CHROMA_KEY, palette);
  cleanAlpha(image, true, isBackground);
  return scaleBattleFrame(image, palette, signal);
}

export async function scaleBattleFrame(image: PngImage, palette: readonly string[], signal?: AbortSignal) {
  const frame = await unfakePixels(image, BATTLE_FRAME_SCALE, palette, signal);
  cleanAlpha(frame, true);
  return frame;
}
