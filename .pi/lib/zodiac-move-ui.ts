import { readFileSync } from "node:fs";
import { decodePng, encodePng, type PngImage } from "./art-png.ts";

const plateFile = new URL("../../reference/art-samples/hud-frame/216-54-54-54.png", import.meta.url);
const highlightFile = new URL("../../reference/art-samples/hud-frame/270-54-54-54.png", import.meta.url);
const highlightColors = new Set([0x6497b9ff, 0x8abbdbff, 0xa8d4f0ff]);
const iconSize = 48;
const offset = 3;

// In build 27106769, the normal skill button clips with hud_slot_sheet.png at
// (216,0,54,54). These symmetric row insets describe the mask at the icon's offset.
const inset = [19, 17, 15, 13, 12, 11, 10, 9, 9, 8, 8, 7, 7, 6, 6, 6, 6, 6];
const mask = Buffer.alloc(iconSize * iconSize * 4);
for (let y = 0; y < iconSize; y++) {
  const start = inset[Math.min(y, iconSize - 1 - y) - 6];
  if (start !== undefined) mask.fill(255, 4 * (y * iconSize + start), 4 * ((y + 1) * iconSize - start));
}

export function zodiacMoveMaskPng(): Buffer {
  return encodePng({ width: iconSize, height: iconSize, rgba: mask });
}

function checkSize(icon: PngImage) {
  if (icon.width !== iconSize || icon.height !== iconSize) throw new Error("Expected a 48x48 Zodiac Move icon.");
}

export function clippedZodiacMovePixels(icon: PngImage): number {
  checkSize(icon);
  let clipped = 0;
  for (let alpha = 3; alpha < mask.length; alpha += 4) {
    if (icon.rgba[alpha] && !mask[alpha]) clipped++;
  }
  return clipped;
}

let highlightPlate: PngImage | undefined;

export function coveredZodiacMoveHighlightPixels(icon: PngImage): number {
  checkSize(icon);
  const plate = highlightPlate ??= decodePng(readFileSync(highlightFile));
  let covered = 0;
  for (let y = 0; y < iconSize; y++) {
    for (let x = 0; x < iconSize; x++) {
      const alpha = icon.rgba[4 * (y * iconSize + x) + 3];
      const pixel = 4 * ((y + offset) * plate.width + x + offset);
      if (alpha === 255 && highlightColors.has(plate.rgba.readUInt32BE(pixel))) covered++;
    }
  }
  return covered;
}

// Match the cut approved in the game button. Sample a ring just beyond the cut
// to distinguish a flat disk from normally sized art and irregular silhouettes.
const center = (iconSize - 1) / 2;
const trimRadius = 18.5;
const probeRadius = [19.5, 20.5] as const;
const maxDiskRadius = 26;
const distances = Array.from({ length: iconSize ** 2 }, (_, i) =>
  (i % iconSize - center) ** 2 + (Math.floor(i / iconSize) - center) ** 2);
const diskProbe = distances.flatMap((distance, i) =>
  distance > probeRadius[0] ** 2 && distance <= probeRadius[1] ** 2 ? [i] : []);
const probePixels = new Set(diskProbe);
const minDiskCoverage = Math.ceil(diskProbe.length * 0.75);
const minSeparatedCoverage = Math.ceil(diskProbe.length * 2 / 3);

function adjacent(i: number): number[] {
  const x = i % iconSize;
  const y = Math.floor(i / iconSize);
  const neighbors: number[] = [];
  if (x > 0) neighbors.push(i - 1);
  if (x < iconSize - 1) neighbors.push(i + 1);
  if (y > 0) neighbors.push(i - iconSize);
  if (y < iconSize - 1) neighbors.push(i + iconSize);
  return neighbors;
}

function expandRegion(region: number[], visited: Uint8Array, accepts: (i: number) => boolean): number[] {
  for (let next = 0; next < region.length; next++) {
    for (const neighbor of adjacent(region[next])) {
      if (visited[neighbor] || !accepts(neighbor)) continue;
      visited[neighbor] = 1;
      region.push(neighbor);
    }
  }
  return region;
}

function exteriorTransparency(pixels: Uint32Array): Uint8Array {
  const exterior = new Uint8Array(pixels.length);
  const seeds: number[] = [];
  for (let i = 0; i < pixels.length; i++) {
    if ((pixels[i] & 255) !== 0 || adjacent(i).length === 4) continue;
    exterior[i] = 1;
    seeds.push(i);
  }
  expandRegion(seeds, exterior, i => (pixels[i] & 255) === 0);
  return exterior;
}

function eraseOutsideDisk(icon: PngImage, region: Iterable<number>) {
  const rgba = Buffer.from(icon.rgba);
  let removed = 0;
  for (const i of region) {
    if (distances[i] <= trimRadius ** 2 || !rgba[i * 4 + 3]) continue;
    rgba.writeUInt32BE(0, i * 4);
    removed++;
  }
  return { image: removed ? { ...icon, rgba } : icon, removed };
}

export function hardTrimZodiacMove(icon: PngImage) {
  checkSize(icon);
  return eraseOutsideDisk(icon, distances.keys());
}

export function trimZodiacMoveBase(icon: PngImage, allowSeparated = true): { image: PngImage; removed: number } {
  checkSize(icon);
  const unchanged = { image: icon, removed: 0 };
  const pixels = Uint32Array.from(distances, (_, i) => icon.rgba.readUInt32BE(i * 4));
  const counts = new Map<number, number>();
  for (const i of diskProbe) {
    const color = pixels[i];
    if ((color & 255) === 255) counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  const minCoverage = allowSeparated ? minSeparatedCoverage : minDiskCoverage;
  const diskColor = [...counts].find(([, count]) => count >= minCoverage)?.[0];
  if (diskColor === undefined) return unchanged;
  const hasDistinctSubject = pixels.some((color, i) =>
    color !== diskColor && (color & 255) === 255 && distances[i] <= trimRadius ** 2);
  if (!hasDistinctSubject) return unchanged;

  const visited = new Uint8Array(pixels.length);
  const parts: { region: number[]; onProbe: number }[] = [];
  for (const start of diskProbe) {
    if (visited[start] || pixels[start] !== diskColor) continue;
    visited[start] = 1;
    const region = expandRegion([start], visited, i => pixels[i] === diskColor);
    const onProbe = region.filter(i => probePixels.has(i)).length;
    if (onProbe >= minDiskCoverage) {
      if (region.some(i => distances[i] > maxDiskRadius ** 2)) return unchanged;
      return eraseOutsideDisk(icon, region);
    }
    parts.push({ region, onProbe });
  }
  if (!allowSeparated || parts.length < 2) return unchanged;

  // Only combine components that trace the same outer rim. Small internal
  // pockets and detached same-color specks do not supply a continuous arc.
  const exterior = exteriorTransparency(pixels);
  const arcs = parts.flatMap(part => {
    if (part.onProbe < 3 || part.region.some(i => distances[i] > maxDiskRadius ** 2)) return [];
    const edge = part.region.filter(i => distances[i] > trimRadius ** 2 && adjacent(i).some(i => exterior[i]));
    if (edge.length < 4) return [];
    return [{ ...part, radius: Math.sqrt(Math.max(...edge.map(i => distances[i]))) }];
  });
  const strongest = arcs.sort((a, b) => b.onProbe - a.onProbe)[0];
  if (!strongest) return unchanged;
  const sameRim = arcs.filter(arc => Math.abs(arc.radius - strongest.radius) <= 1);
  if (sameRim.length < 2 || sameRim.reduce((sum, part) => sum + part.onProbe, 0) < minSeparatedCoverage) return unchanged;
  return eraseOutsideDisk(icon, sameRim.flatMap(part => part.region));
}

export function mountZodiacMove(icon: PngImage): Buffer {
  checkSize(icon);
  const plate = decodePng(readFileSync(plateFile));
  for (let y = 0; y < iconSize; y++) {
    for (let x = 0; x < iconSize; x++) {
      const src = 4 * (y * iconSize + x);
      const alpha = icon.rgba[src + 3];
      if (!alpha || !mask[src + 3]) continue;
      const dst = 4 * ((y + offset) * plate.width + x + offset);
      // All pixels within the mask lie over opaque button art.
      for (let channel = 0; channel < 3; channel++) {
        plate.rgba[dst + channel] = Math.round((icon.rgba[src + channel] * alpha + plate.rgba[dst + channel] * (255 - alpha)) / 255);
      }
    }
  }
  return encodePng(plate);
}
