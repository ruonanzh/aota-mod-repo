import type { PngImage } from "./art-png.ts";
import { BATTLE_CHROMA_KEY, scaleBattleFrame } from "./champion-battle-geometry.ts";
import { cleanAlpha, colorDistance, rgb, validateChromaKey } from "./static-art.ts";
import type { Rgb } from "../../tools/art-portrait/outline.ts";

type Bin = { red: number; green: number; blue: number; count: number };

function onEdge(rgba: Buffer, i: number, stride: number) {
  return i % stride === 0 || i % stride === stride - 4 ||
    !rgba[i - 1] || !rgba[i + 7] || !rgba[i - stride + 3] || !rgba[i + stride + 3];
}

// Group nearby video colors to absorb small differences from compression.
// Sample inside the keyed silhouette to avoid color bleed from the background.
function histogram({ width, rgba }: PngImage) {
  const bins = new Map<number, Bin>();
  const stride = width * 4;
  for (let i = stride; i < rgba.length - stride; i += 4) {
    if (!rgba[i + 3] || onEdge(rgba, i, stride)) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const peak = Math.max(r, g, b);
    if (peak < 145 || peak - Math.min(r, g, b) < 45 || (r - g > 30 && b - g > 30)) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key) ?? { red: 0, green: 0, blue: 0, count: 0 };
    bin.red += r;
    bin.green += g;
    bin.blue += b;
    bin.count++;
    bins.set(key, bin);
  }
  return bins;
}

function mean({ red, green, blue, count }: Bin): Rgb {
  return [Math.round(red / count), Math.round(green / count), Math.round(blue / count)];
}

export function clipColors(pose: PngImage, frames: PngImage[], palette: readonly string[]) {
  const known = palette.map(rgb);
  for (const bin of histogram(pose).values()) {
    if (bin.count >= 24) known.push(mean(bin));
  }

  const samples = frames.map(histogram);
  const totals = new Map<number, Bin>();
  for (const frame of samples) {
    for (const [key, bin] of frame) {
      const total = totals.get(key) ?? { red: 0, green: 0, blue: 0, count: 0 };
      total.red += bin.red;
      total.green += bin.green;
      total.blue += bin.blue;
      total.count += bin.count;
      totals.set(key, total);
    }
  }

  const selected: Rgb[] = [];
  for (const bin of [...totals.values()].sort((a, b) => b.count - a.count)) {
    if (bin.count < 160 || selected.length === 4) break;
    const color = mean(bin);
    if (known.some(other => colorDistance(color, other) < 30) ||
        selected.some(other => colorDistance(color, other) < 28)) continue;
    // A peak in a single sampled frame is enough for a brief weapon flash.
    const counts = samples.map(frame => {
      let count = 0;
      for (const sample of frame.values()) {
        if (colorDistance(color, mean(sample)) < 32) count += sample.count;
      }
      return count;
    });
    const firstOnly = counts.slice(1).every(count => count === 0);
    const baseline = firstOnly ? 0 : counts[0];
    if (Math.max(...counts) >= Math.max(260, 4 * baseline)) selected.push(color);
  }
  return selected.map(color => "#" + Buffer.from(color).toString("hex"));
}

// A one-pixel slash can consist entirely of edge pixels. Only reject recurring fringes.
export function usedClipColors(frames: PngImage[], candidates: string[]) {
  return candidates.filter(color => {
    const value = Number.parseInt(color.slice(1), 16);
    let pixels = 0, edges = 0, appearances = 0;
    for (const { width, rgba } of frames) {
      const before = pixels;
      const stride = width * 4;
      for (let i = 0; i < rgba.length; i += 4) {
        if (!rgba[i + 3] || rgba.readUIntBE(i, 3) !== value) continue;
        pixels++;
        if (onEdge(rgba, i, stride)) edges++;
      }
      if (pixels > before) appearances++;
    }
    return appearances === 1 || edges < pixels * 0.8;
  });
}

export async function processClipFrames(
  pose: PngImage, decoded: PngImage[], base: readonly string[], signal?: AbortSignal,
) {
  const { isBackground } = validateChromaKey(BATTLE_CHROMA_KEY, base);
  for (const image of decoded) cleanAlpha(image, true, isBackground);
  const candidates = clipColors(pose, decoded, base);
  const scale = async (colors: readonly string[]) => {
    const frames: PngImage[] = [];
    for (const image of decoded) frames.push(await scaleBattleFrame(image, colors, signal));
    return frames;
  };
  let frames = await scale([...base, ...candidates]);
  const addedColors = usedClipColors(frames, candidates);
  const palette = [...base, ...addedColors];
  if (addedColors.length !== candidates.length) frames = await scale(palette);
  return { frames, addedColors, palette };
}
