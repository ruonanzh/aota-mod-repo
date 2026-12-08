import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { addOutline, type Rgb } from "../../tools/art-portrait/outline.ts";
import { checkDimensions, decodePng, encodePng, readPngSize, type PngImage } from "./art-png.ts";
import { clippedScrollPixels } from "./scroll-ui.ts";
import { clippedZodiacMovePixels, coveredZodiacMoveHighlightPixels, hardTrimZodiacMove, trimZodiacMoveBase } from "./zodiac-move-ui.ts";
import { unfakePixels, unfakeVisiblePalette } from "./art-unfake.ts";

export type ArtSize = readonly [width: number, height: number];
export type ArtCrop = readonly [x: number, y: number, width: number, height: number];
type AlphaRule = "opaque" | "transparent" | "clear-corners" | "either";

const slots = {
  upgrade: { size: [24, 24], alpha: "opaque", folders: ["upgrade-leader", "upgrade-solo", "upgrade-pair"], needsStyleReference: true },
  champion_portrait: { size: [172, 212], alpha: "transparent", folders: ["champion-portrait"], needsStyleReference: false },
  champion_face: { size: [48, 48], alpha: "either", folders: ["champion-face"], needsStyleReference: false },
  champion_symbol: { size: [16, 16], alpha: "transparent", folders: ["champion-small"], needsStyleReference: false },
  champion_move: { size: [48, 48], alpha: "transparent", folders: ["champion-move", "champion-replacement-move"], needsStyleReference: true },
  scroll: { size: [48, 48], alpha: "clear-corners", folders: ["scroll-common", "scroll-champion", "scroll-conditional"], needsStyleReference: true },
  zodiac_portrait: { size: [100, 128], alpha: "clear-corners", folders: ["zodiac-portrait"], needsStyleReference: false },
  zodiac_symbol: { size: [16, 16], alpha: "transparent", folders: ["zodiac-symbol"], needsStyleReference: true },
  zodiac_move: { size: [48, 48], alpha: "clear-corners", folders: ["zodiac-move"], needsStyleReference: true },
} satisfies Record<string, { size: ArtSize; alpha: AlphaRule; folders: string[]; needsStyleReference: boolean }>;

export type StaticArtType = keyof typeof slots;
export const STATIC_ART_TYPES = Object.keys(slots) as StaticArtType[];

function sameSize(a: ArtSize, b: ArtSize) {
  return a[0] === b[0] && a[1] === b[1];
}

export function getStaticSpec(type: StaticArtType, size: ArtSize = slots[type].size) {
  checkDimensions(...size);
  const slot = slots[type];
  if (type !== "zodiac_portrait" && !sameSize(size, slot.size)) {
    throw new Error(`${type} requires a ${slot.size.join("x")} PNG.`);
  }
  const portrait = type.endsWith("_portrait");
  const canvas: ArtSize = portrait ? [1152, 1536] : [1024, 1024];
  const opaqueGeneration = slot.alpha === "opaque" || type === "champion_move" || type === "scroll" || type === "zodiac_move";
  return {
    size, canvas,
    aspectRatio: portrait ? "3:4" as const : "1:1" as const,
    background: opaqueGeneration ? "opaque" as const : "transparent" as const,
    needsStyleReference: slot.needsStyleReference,
    alpha: slot.alpha,
  };
}

interface Sample {
  file: string;
  resource_id: string;
  name_zh: string;
  resource: string;
  binding: string;
  region: ArtCrop;
  texture: string;
  size: ArtSize;
}

export async function listStaticReferences(root: string, type: StaticArtType) {
  const base = "reference/art-samples";
  const manifest: { samples: Sample[]; steam_build: string } = JSON.parse(await readFile(join(root, base, "sources.json"), "utf8"));
  const folders = slots[type].folders;
  const selected = manifest.samples.filter(({ file }) => {
    const [folder, name, nested] = file.split("/");
    return folders.includes(folder) && !nested && /^[a-z0-9_-]+\.png$/i.test(name);
  });
  return Promise.all(selected.map(async (sample) => {
    const path = `${base}/${sample.file}`;
    const { width, height } = readPngSize(await readFile(join(root, path)));
    const size: ArtSize = [width, height];
    if (!sameSize(size, sample.size)) throw new Error(`Reference PNG does not match its source dimensions: ${path}`);
    return {
      id: sample.resource_id, path, size, resource: sample.resource, binding: sample.binding,
      ...(type === "scroll" ? { pool: sample.file.startsWith("scroll-common/") ? "common" as const : "champion" as const } : {}),
      region: sample.region, texture: sample.texture, nameZh: sample.name_zh, steamBuild: manifest.steam_build,
    };
  }));
}

function normalizeColor(color: string) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error("Use #RRGGBB for colors.");
  return color.toLowerCase();
}

export function normalizePalette(palette: readonly string[]): string[] {
  if (!palette.length) throw new Error("The palette must contain at least one color.");
  return [...new Set(palette.map(normalizeColor))];
}

function rgb(color: string): Rgb {
  const [r, g, b] = Buffer.from(color.slice(1), "hex");
  return [r, g, b];
}

function compositeOver(image: PngImage, background: Rgb) {
  for (let i = 0; i < image.rgba.length; i += 4) {
    const alpha = image.rgba[i + 3] / 255;
    if (alpha === 1) continue;
    for (let channel = 0; channel < 3; channel++) {
      image.rgba[i + channel] = Math.round(image.rgba[i + channel] * alpha + background[channel] * (1 - alpha));
    }
    image.rgba[i + 3] = 255;
  }
}

export function newImage(width: number, height: number): PngImage {
  checkDimensions(width, height);
  return { width, height, rgba: Buffer.alloc(4 * width * height) };
}

export function blitNearest(target: PngImage, source: PngImage, x: number, y: number, scale: number) {
  const stride = 4 * target.width;
  const row = Buffer.alloc(4 * source.width * scale);
  for (let sy = 0; sy < source.height; sy++) {
    for (let sx = 0; sx < source.width; sx++) {
      const from = 4 * (sy * source.width + sx);
      row.fill(source.rgba.subarray(from, from + 4), 4 * sx * scale, 4 * (sx + 1) * scale);
    }
    for (let repeat = 0; repeat < scale; repeat++) {
      row.copy(target.rgba, (y + sy * scale + repeat) * stride + 4 * x);
    }
  }
}

export interface StaticGeometry {
  canvas: ArtSize;
  size: ArtSize;
  crop: ArtCrop;
  scale: number;
}

export function referenceGeometry(size: ArtSize, canvas: ArtSize): StaticGeometry {
  checkDimensions(...size);
  checkDimensions(...canvas);
  const scale = Math.floor(Math.min(canvas[0] / size[0], canvas[1] / size[1]));
  if (Math.min(...canvas) < 32 || scale < 1) throw new Error("The reference canvas must be at least 32 px per side and contain the source.");
  const width = size[0] * scale;
  const height = size[1] * scale;
  const x = Math.floor((canvas[0] - width) / 2);
  const y = Math.floor((canvas[1] - height) / 2);
  return { canvas, size, crop: [x, y, width, height], scale };
}

export function prepareStaticReference(source: Buffer, canvas: ArtSize, backgroundColor?: string) {
  const image = decodePng(source);
  const geometry = referenceGeometry([image.width, image.height], canvas);
  const { crop: [x, y], scale } = geometry;
  const target = newImage(...canvas);
  if (backgroundColor !== undefined) {
    const color = rgb(normalizeColor(backgroundColor));
    target.rgba.fill(Buffer.from([...color, 255]));
    compositeOver(image, color);
  }
  blitNearest(target, image, x, y, scale);
  return { png: encodePng(target), geometry };
}

export function createPaletteSwatch(palette: readonly string[]): Buffer {
  const colors = normalizePalette(palette);
  const columns = Math.ceil(Math.sqrt(colors.length));
  const rows = Math.ceil(colors.length / columns);
  const cells = newImage(columns, rows);
  for (let i = 0; i < columns * rows; i++) {
    cells.rgba.set([...rgb(colors[Math.min(i, colors.length - 1)]), 255], 4 * i);
  }
  const tile = 64;
  const target = newImage(columns * tile, rows * tile);
  blitNearest(target, cells, 0, 0, tile);
  return encodePng(target);
}

export function enlargePng(source: Buffer, scale: number): Buffer {
  return padComparison(source, undefined, scale);
}

export function padComparison(source: Buffer, reference?: Buffer, scale = 1): Buffer {
  if (!Number.isSafeInteger(scale) || scale < 1) throw new Error("Preview scale must be a positive integer.");
  const left = decodePng(source);
  const right = reference && decodePng(reference);
  const width = left.width + (right ? 2 + right.width : 0);
  const height = Math.max(left.height, right ? right.height : 0);
  const result = newImage(width * scale, height * scale);
  blitNearest(result, left, 0, Math.floor((height - left.height) / 2) * scale, scale);
  if (right) blitNearest(result, right, (left.width + 2) * scale, Math.floor((height - right.height) / 2) * scale, scale);
  return encodePng(result);
}

interface StaticCheckOptions {
  type: StaticArtType;
  size?: ArtSize;
  palette?: readonly string[];
  outline?: string;
}

export interface StaticCheck {
  ok: boolean;
  errors: string[];
  observations: string[];
  size: ArtSize;
  colors: string[];
  colorCount: number;
  paletteMismatches: number;
  clippedPixels?: number;
  highlightCoveredPixels?: number;
  alpha: { opaque: number; transparent: number; partial: number; transparentCorners: number };
  bounds: ArtCrop | null;
}

function outlineFor(type: StaticArtType, requested?: string): string | undefined {
  if (type === "champion_symbol") {
    if (requested !== undefined && normalizeColor(requested) !== "#000000") throw new Error("Champion symbols require a pure black outline.");
    return "#000000";
  }
  if (type === "zodiac_symbol" && requested === undefined) return "#000000";
  if (requested === undefined) return undefined;
  if (type !== "zodiac_symbol" && type !== "scroll") throw new Error("An outline color applies to symbols and Scrolls only.");
  return normalizeColor(requested);
}

function measure(image: PngImage, options: StaticCheckOptions): StaticCheck {
  const { width, height, rgba } = image;
  const { type, palette } = options;
  const spec = getStaticSpec(type, options.size);
  const size: ArtSize = [width, height];
  const outline = outlineFor(type, options.outline);
  const colorNumber = (color: string) => Number.parseInt(color.slice(1), 16);
  const colorHex = (color: number) => "#" + color.toString(16).padStart(6, "0");
  const allowed = palette && new Set(normalizePalette(palette).map(colorNumber));
  if (type.endsWith("_symbol") && outline === "#000000") allowed?.add(colorNumber(outline));
  // One bit per possible RGB value keeps an accidental raw-image check bounded.
  const seen = new Uint8Array(1 << 21);
  const colors: string[] = [], unexpected: string[] = [];
  let colorCount = 0, paletteMismatches = 0;
  const alpha = { opaque: 0, transparent: 0, partial: 0, transparentCorners: 0 };
  let left = width, top = height, right = -1, bottom = -1;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) {
      alpha.transparent++;
      continue;
    }
    if (rgba[i + 3] === 255) alpha.opaque++;
    else alpha.partial++;
    const color = rgba.readUInt32BE(i) >>> 8;
    const octet = color >>> 3, bit = 1 << (color & 7);
    if ((seen[octet] & bit) === 0) {
      seen[octet] |= bit;
      colorCount++;
      if (colors.length < 64) colors.push(colorHex(color));
      if (allowed && !allowed.has(color)) {
        paletteMismatches++;
        if (unexpected.length < 8) unexpected.push(colorHex(color));
      }
    }
    const x = (i / 4) % width;
    const y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  alpha.transparentCorners = [0, width - 1, (height - 1) * width, height * width - 1].filter((i) => rgba[4 * i + 3] === 0).length;
  const errors: string[] = [];
  const observations: string[] = [];
  const correctSize = sameSize(size, spec.size);
  if (!correctSize) errors.push(`Expected ${spec.size.join("x")} px, received ${size.join("x")} px.`);
  let clippedPixels: number | undefined;
  if (correctSize && type === "scroll") clippedPixels = clippedScrollPixels(image);
  const isZodiacMove = correctSize && type === "zodiac_move";
  if (isZodiacMove) clippedPixels = clippedZodiacMovePixels(image);
  if (colorCount === 0) errors.push("The image has no visible pixels.");
  if (spec.alpha === "opaque" && alpha.opaque !== width * height) errors.push("The image must be completely opaque.");
  if (spec.alpha === "transparent" && alpha.transparent === 0) errors.push("The image needs a transparent background.");
  if (spec.alpha === "clear-corners" && alpha.transparentCorners !== 4) errors.push("The image must leave all four corners transparent.");
  if (type === "zodiac_portrait" && alpha.partial && !alpha.opaque) errors.push("The Zodiac portrait has no fully opaque pixels.");
  if (type.endsWith("_symbol") && alpha.partial) errors.push("Symbol alpha must be binary.");
  if (type === "scroll" && alpha.partial) errors.push("Scroll alpha must be binary.");
  if (type === "zodiac_move" && alpha.partial) errors.push("Zodiac Move alpha must be binary.");
  if (type === "champion_symbol" && !alpha.transparentCorners) observations.push("Original champion symbols leave at least one transparent corner.");
  if (type === "champion_portrait" && bottom !== height - 1) observations.push("Original champion portraits reach the bottom edge.");
  if (type === "zodiac_symbol" && (left > 0 || top > 0 || right < width - 1 || bottom < height - 1)) {
    observations.push("Original zodiac symbols reach all four edges.");
  }
  if (outline && correctSize) {
    const ink = colorNumber(outline);
    const hasInk = (seen[ink >>> 3] & (1 << (ink & 7))) !== 0;
    const { added, recoloured } = addOutline(image, rgb(outline), type === "scroll");
    if (!hasInk || added || recoloured) {
      const subject = type === "scroll" ? "Scroll" : "symbol";
      errors.push(`The visible ${subject} needs a complete ${outline} outline.`);
    }
  }
  if (paletteMismatches) errors.push(`${paletteMismatches} visible color(s) outside the palette: ${unexpected.join(", ")}.`);
  const bounds: ArtCrop | null = right < 0 ? null : [left, top, right - left + 1, bottom - top + 1];
  return {
    ok: errors.length === 0, errors, observations, size, colors: colors.sort(), colorCount, paletteMismatches,
    ...(clippedPixels === undefined ? {} : { clippedPixels }),
    ...(isZodiacMove ? { highlightCoveredPixels: coveredZodiacMoveHighlightPixels(image) } : {}),
    alpha, bounds,
  };
}

export function checkStatic(source: Buffer, options: StaticCheckOptions): StaticCheck {
  return measure(decodePng(source), options);
}

export function validCrop([x, y, width, height]: ArtCrop, [canvasWidth, canvasHeight]: ArtSize) {
  return [x, y, width, height].every(Number.isSafeInteger) &&
    x >= 0 && y >= 0 && width >= 1 && height >= 1 && x + width <= canvasWidth && y + height <= canvasHeight;
}

function matchReference(size: ArtSize, geometry: StaticGeometry) {
  const { canvas, crop, scale } = geometry;
  checkDimensions(...canvas);
  checkDimensions(...geometry.size);
  if (!Number.isSafeInteger(scale) || scale < 1 || !validCrop(crop, canvas) ||
      crop[2] !== geometry.size[0] * scale || crop[3] !== geometry.size[1] * scale) {
    throw new Error("Invalid reference crop geometry.");
  }
  const [width, height] = size;
  const [refWidth, refHeight] = canvas;
  const map = (value: number) => value * width / refWidth;
  const cropScaled: ArtCrop = [map(crop[0]), map(crop[1]), map(crop[2]), map(crop[3])];
  const scaleScaled = scale * width / refWidth;
  if (width * refHeight !== height * refWidth || scaleScaled < 1 || !validCrop(cropScaled, size)) {
    throw new Error(`The raw ${size.join("x")} PNG cannot map the ${canvas.join("x")} reference to an in-bounds integer crop. Supply a verified crop.`);
  }
  return { crop: cropScaled, scale: scaleScaled };
}

function centeredCrop([width, height]: ArtSize, [w, h]: ArtSize): ArtCrop {
  let gcd = w, remainder = h;
  while (remainder !== 0) [gcd, remainder] = [remainder, gcd % remainder];
  const count = Math.floor(Math.min(width * gcd / w, height * gcd / h));
  const cropWidth = w * count / gcd, cropHeight = h * count / gcd;
  return [Math.floor((width - cropWidth) / 2), Math.floor((height - cropHeight) / 2), cropWidth, cropHeight];
}

export function cropPixels(source: PngImage, [x, y, w, h]: ArtCrop): PngImage {
  const image = newImage(w, h);
  for (let row = 0; row < h; row++) {
    const offset = 4 * ((y + row) * source.width + x);
    source.rgba.copy(image.rgba, 4 * row * w, offset, offset + w * 4);
  }
  return image;
}

function padZodiacSymbol(source: PngImage, targetSide: number) {
  const { width, height } = source;
  // Leave one output pixel on each edge for the symbol stroke.
  const scale = Math.ceil(Math.max(width, height) / (targetSide - 2));
  const side = targetSide * scale;
  const image = newImage(side, side);
  blitNearest(image, source, Math.floor((side - width) / 2), Math.floor((side - height) / 2), 1);
  return { image, scale };
}

function auditGrid(image: PngImage, [columns, rows]: ArtSize) {
  const { width, height, rgba } = image;
  // A pixel belongs to the cell that contains its center, including fractional grids.
  const edge = (index: number, total: number, cells: number) => Math.ceil(index * total / cells - 0.5);
  let mixedCells = 0;
  for (let row = 0; row < rows; row++) {
    const top = edge(row, height, rows), bottom = edge(row + 1, height, rows);
    for (let column = 0; column < columns; column++) {
      const left = edge(column, width, columns), right = edge(column + 1, width, columns);
      const first = (top * width + left) * 4;
      const color = rgba.readUInt32BE(first);
      const invisible = rgba[first + 3] === 0;
      let mixed = false;
      for (let y = top; y < bottom && !mixed; y++) {
        for (let x = left; x < right && !mixed; x++) {
          const index = (y * width + x) * 4;
          mixed = invisible ? rgba[index + 3] !== 0 : rgba.readUInt32BE(index) !== color;
        }
      }
      if (mixed) mixedCells++;
    }
  }
  return { mixedCells, cells: columns * rows };
}

function colorDistance(a: Rgb, b: Rgb) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

function isMagentaBackground([r, g, b]: Rgb) {
  return r - g > 55 && b - g > 50 && r > 115 && b > 100;
}

export function selectStaticChromaKey(palette?: readonly string[]) {
  const colors = (palette ? normalizePalette(palette) : []).map(rgb);
  if (!colors.some(isMagentaBackground)) return "#ff00ff";
  const options = ["#00ff00", "#00ffff", "#0000ff", "#ffff00", "#ff0000"];
  const [best] = options.map((key) => ({ key, distance: Math.min(...colors.map((color) => colorDistance(color, rgb(key)))) }))
    .sort((a, b) => b.distance - a.distance);
  if (best.distance <= 32) throw new Error("Select a background key well separated from the approved palette.");
  return best.key;
}

export function validateChromaKey(color: string, protectedPalette: readonly string[]) {
  const chromaKey = normalizeColor(color);
  const protectedColors = protectedPalette.map(rgb);
  const key = rgb(chromaKey);
  const distance = Math.min(...protectedColors.map((entry) => colorDistance(entry, key)));
  if (distance === 0 || (chromaKey === "#ff00ff" && protectedColors.some(isMagentaBackground))) {
    throw new Error("The background key overlaps the palette or outline color.");
  }
  const tolerance = Math.min(32, Math.floor((distance - 1) / 2));
  const isBackground = chromaKey === "#ff00ff" ? isMagentaBackground : (entry: Rgb) => colorDistance(entry, key) <= tolerance;
  return { chromaKey, isBackground };
}

export function validateStaticColors(options: StaticCheckOptions & { chromaKey?: string }) {
  const { type, chromaKey } = options;
  const palette = options.palette && normalizePalette(options.palette);
  const outline = outlineFor(type, options.outline);
  if ((type === "scroll" || (type === "zodiac_symbol" && outline !== "#000000")) && outline && palette && !palette.includes(outline)) {
    const subject = type === "scroll" ? "Scroll" : "Zodiac";
    throw new Error(`Select a ${subject} outline color from the supplied palette.`);
  }
  const key = chromaKey ? validateChromaKey(chromaKey, [...(palette ?? []), ...(outline ? [outline] : [])]) : undefined;
  return { palette, outline, chromaKey: key?.chromaKey ?? chromaKey, isBackground: key?.isBackground };
}

export function cleanAlpha(image: PngImage, binary: boolean, isBackground?: (color: Rgb) => boolean) {
  const { rgba } = image;
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3];
    const keyed = isBackground?.([rgba[i], rgba[i + 1], rgba[i + 2]]);
    if (alpha === 0 || (binary && alpha < 128) || keyed) rgba.fill(0, i, i + 4);
    else if (binary) rgba[i + 3] = 255;
  }
}

interface ProcessStaticOptions extends StaticCheckOptions {
  source: Buffer;
  chromaKey?: string;
  crop?: ArtCrop;
  geometry?: StaticGeometry;
  scale?: number;
  exportPortraitPalette?: boolean;
  recordedZodiacMove?: Buffer;
  signal?: AbortSignal;
}

function finishStaticPixels(
  image: PngImage, options: StaticCheckOptions, recordedZodiacMove?: Buffer, check = measure(image, options),
) {
  const png = encodePng(image);
  if (options.type !== "zodiac_move") return { png, check };
  const unchanged = { png, check, trimmedBasePixels: 0, hardTrimmedPixels: 0 };
  if (!check.ok) return unchanged;

  // Resume never replaces an asset published by either earlier trim policy.
  if (recordedZodiacMove?.equals(png)) return unchanged;
  if (recordedZodiacMove) {
    const legacy = trimZodiacMoveBase(image, false);
    if (legacy.removed && recordedZodiacMove.equals(encodePng(legacy.image))) {
      return { ...unchanged, png: recordedZodiacMove, check: measure(legacy.image, options), trimmedBasePixels: legacy.removed };
    }
  }

  const trim = trimZodiacMoveBase(image);
  const candidate = trim.removed ? measure(trim.image, options) : check;
  const candidatePng = trim.removed ? encodePng(trim.image) : png;
  const blueFramePixels = 300;
  const minVisibleFramePixels = 200;
  if (blueFramePixels - (candidate.highlightCoveredPixels ?? 0) >= minVisibleFramePixels) {
    return { png: candidatePng, check: candidate, trimmedBasePixels: trim.removed, hardTrimmedPixels: 0 };
  }
  const hard = hardTrimZodiacMove(trim.image);
  return {
    png: encodePng(hard.image), check: measure(hard.image, options),
    trimmedBasePixels: trim.removed, hardTrimmedPixels: hard.removed,
  };
}

export async function processStatic(options: ProcessStaticOptions) {
  const { type, source, geometry, chromaKey, signal } = options;
  signal?.throwIfAborted();
  const spec = getStaticSpec(type, options.size);
  const input = decodePng(source);
  const actualSize: ArtSize = [input.width, input.height];
  const { palette, outline, isBackground } = validateStaticColors(options);
  if (geometry && options.crop) throw new Error("Choose the reference geometry or supply an explicit crop.");
  if (geometry && !sameSize(spec.size, geometry.size)) throw new Error("Reference crop geometry does not match the game slot size.");
  const referenceMapping = geometry && matchReference(actualSize, geometry);
  const requested: ArtCrop = options.crop ?? [0, 0, ...actualSize];
  const framedSize: ArtSize = [requested[2], requested[3]];
  const fitSymbol = type === "zodiac_symbol" && !geometry && options.scale === undefined &&
    !sameSize(framedSize, spec.size) && !sameSize(framedSize, [48, 48]);
  const crop = fitSymbol ? requested : referenceMapping?.crop ?? options.crop ?? centeredCrop(actualSize, spec.size);
  const [w, h] = spec.size;
  let scale = crop[2] / w;
  if (fitSymbol && !validCrop(crop, actualSize)) throw new Error("Supply an in-bounds crop for the Zodiac Symbol.");
  if (!fitSymbol && (!validCrop(crop, actualSize) || scale < 1 || crop[2] * h !== crop[3] * w)) {
    throw new Error(`Supply an in-bounds crop with a ${w}:${h} ratio and at least ${w}x${h} px.`);
  }
  if (options.exportPortraitPalette && (type === "champion_portrait" || options.crop) && !Number.isInteger(scale)) {
    throw new Error(`Supply an in-bounds crop that is an integer multiple of ${w}x${h} px.`);
  }
  if (options.scale !== undefined && options.scale !== scale) throw new Error(`The crop requires a scale of ${scale}.`);
  let image = cropPixels(input, crop);
  if (fitSymbol) ({ image, scale } = padZodiacSymbol(image, w));
  const rawReference = geometry && referenceMapping && {
    actualSize,
    referenceSize: geometry.canvas,
    matchesReferenceCanvas: sameSize(actualSize, geometry.canvas),
    ...auditGrid(image, geometry.size),
  };
  const checkOptions = { type, size: spec.size, palette, outline: options.outline };
  const mapping = { crop, scale };
  if (options.exportPortraitPalette) {
    cleanAlpha(image, false, isBackground);
    image = await unfakePixels(image, scale, undefined, signal);
    const colors = palette ?? await unfakeVisiblePalette(image, signal);
    if (colors.length > 0) image = await unfakePixels(image, 1, colors, signal);
    cleanAlpha(image, false);
    const check = measure(image, { ...checkOptions, palette: colors.length ? colors : undefined });
    return { png: encodePng(image), check, mapping, rawReference, portraitPalette: palette ?? check.colors, trimmedBasePixels: undefined, hardTrimmedPixels: undefined };
  }
  if (scale === 1 && !geometry && !options.crop && !chromaKey) {
    const ready = measure(image, checkOptions);
    if (ready.ok) return { ...finishStaticPixels(image, checkOptions, options.recordedZodiacMove, ready), mapping, rawReference };
  }
  const binary = spec.alpha !== "opaque" && type !== "champion_portrait";
  cleanAlpha(image, binary, isBackground);
  if (spec.alpha === "opaque" && palette) compositeOver(image, rgb(palette[0]));
  const before = scale === 1 ? measure(image, checkOptions) : undefined;
  if (before?.ok) return { ...finishStaticPixels(image, checkOptions, options.recordedZodiacMove, before), mapping, rawReference };
  const needsPalette = palette && (!before || before.paletteMismatches > 0);
  const reserveOutline = type.endsWith("_symbol") && before && needsPalette &&
    measure(image, { ...checkOptions, palette: undefined }).ok ? outline : undefined;
  image = await unfakePixels(image, scale, needsPalette ? palette : undefined, signal, reserveOutline);
  cleanAlpha(image, binary);
  if (outline) image = addOutline(image, rgb(outline), type === "scroll").image;
  return { ...finishStaticPixels(image, checkOptions, options.recordedZodiacMove), mapping, rawReference };
}
