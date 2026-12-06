import { join } from "node:path";
import { decodePng, encodePng, type PngImage } from "./art-png.ts";
import { MAX_REFERENCE_BYTES, readRequired } from "./art-tool-files.ts";
import { unfakePixels } from "./art-unfake.ts";
import {
  blitNearest, cleanAlpha, cropPixels, newImage, normalizePalette, selectStaticChromaKey,
  validCrop, validateChromaKey, type ArtCrop, type ArtSize,
} from "./static-art.ts";

const templateDirectory = "reference/animation-templates";

export interface BattleSlot {
  page: number;
  cell: number;
  source_region: ArtCrop;
  reference_crop: ArtCrop;
}

export interface BattleClip {
  fps: number;
  loop: boolean;
  frames: { slot: number; weight: number }[];
}

export interface BattleTemplate {
  name_zh: string;
  scene: string;
  source: string;
  frame_size: ArtSize;
  sprite_offset: ArtSize;
  ground_origin: ArtSize;
  release_register_frame: number;
  facing: string;
  scale: number;
  pages: string[];
  slots: BattleSlot[];
  clips: Record<string, BattleClip>;
  selection_tags_zh: string[];
  role?: string;
  attackStyle?: string;
  motion?: string;
}

export interface BattleCatalog {
  steam_build: string;
  pack_index: string;
  layout: { sheet: ArtSize; columns: number; rows: number; cell: ArtSize; order: "row-major" };
  templates: Record<string, BattleTemplate>;
  default_by_motion: Record<string, string>;
  mesh_generation_verified_pages: string[];
}

export interface BattlePage {
  catalog: BattleCatalog;
  templateId: string;
  template: BattleTemplate;
  pageIndex: number;
  path: string;
  png: Buffer;
  slots: (BattleSlot & { slot: number })[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function integers(values: unknown, length: number) {
  return Array.isArray(values) && values.length === length && values.every(Number.isSafeInteger);
}

function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function natural(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function validateTemplate(id: string, template: BattleTemplate, layout: BattleCatalog["layout"]) {
  const issue = (message: string) => new Error(`Invalid battle template ${id}: ${message}.`);
  if (!/^[a-z0-9_]+$/.test(id) || !isRecord(template) ||
    !nonemptyString(template.name_zh) || !nonemptyString(template.facing) ||
    !nonemptyString(template.scene) || !template.scene.startsWith("res://") ||
    !nonemptyString(template.source) || !template.source.startsWith("res://") ||
    !Array.isArray(template.selection_tags_zh) || !template.selection_tags_zh.every(nonemptyString) ||
    !integers(template.sprite_offset, 2) || !integers(template.ground_origin, 2) ||
    !integers(template.frame_size, 2) || !template.frame_size.every((n) => n > 0) ||
    !natural(template.scale) || template.scale === 0) throw issue("invalid frame geometry or source");

  if (!Array.isArray(template.pages) || !template.pages.length ||
    new Set(template.pages).size !== template.pages.length ||
    !template.pages.every((file) => nonemptyString(file) && file.startsWith(`${id}/`) &&
      /^page-\d+\.png$/.test(file.slice(id.length + 1)))) throw issue("invalid page paths");
  if (!Array.isArray(template.slots) || !template.slots.length) throw issue("no frame slots");

  const [frameWidth, frameHeight] = template.frame_size;
  const [cellWidth, cellHeight] = layout.cell;
  const occupied = new Set<number>(), sourceRegions = new Set<string>(), occupiedPages = new Set<number>();
  for (const slot of template.slots) {
    if (!isRecord(slot) || !natural(slot.page) || slot.page >= template.pages.length ||
      !natural(slot.cell) || slot.cell >= layout.columns * layout.rows ||
      !integers(slot.source_region, 4) || !integers(slot.reference_crop, 4)) throw issue("invalid slot");
    const cellIndex = slot.page * layout.columns * layout.rows + slot.cell;
    const region = slot.source_region.join(",");
    if (occupied.has(cellIndex) || sourceRegions.has(region)) throw issue("duplicate frame slot");
    occupied.add(cellIndex);
    sourceRegions.add(region);
    occupiedPages.add(slot.page);
    const [x, y, width, height] = slot.reference_crop;
    const left = slot.cell % layout.columns * cellWidth;
    const top = Math.floor(slot.cell / layout.columns) * cellHeight;
    const [sourceX, sourceY, sourceWidth, sourceHeight] = slot.source_region;
    if (!validCrop([x - left, y - top, width, height], layout.cell) ||
      width !== frameWidth * template.scale || height !== frameHeight * template.scale ||
      sourceX < 0 || sourceY < 0 || sourceWidth !== frameWidth || sourceHeight !== frameHeight) throw issue("invalid slot crop");
  }
  if (occupiedPages.size !== template.pages.length) throw issue("page without a frame slot");

  if (!isRecord(template.clips)) throw issue("no animation clips");
  for (const [name, clip] of Object.entries(template.clips)) {
    if (!/^[a-z0-9_]+$/.test(name) || !isRecord(clip) ||
      !Number.isFinite(clip.fps) || clip.fps <= 0 || typeof clip.loop !== "boolean" ||
      !Array.isArray(clip.frames) || !clip.frames.length) throw issue(`invalid clip ${name}`);
    for (const frame of clip.frames) {
      if (!isRecord(frame) || !natural(frame.slot) || frame.slot >= template.slots.length ||
        !Number.isFinite(frame.weight) || frame.weight <= 0) throw issue(`invalid frame slot or weight in ${name}`);
    }
  }
  if (!template.clips.idle_forward || !template.clips.release_forward ||
    !natural(template.release_register_frame) ||
    template.release_register_frame >= template.clips.release_forward.frames.length) throw issue("invalid idle or release timing");
}

export function validateBattleCatalog(value: unknown): BattleCatalog {
  const catalog = value as BattleCatalog;
  if (!isRecord(catalog) || !nonemptyString(catalog.steam_build) || !nonemptyString(catalog.pack_index) ||
    !isRecord(catalog.templates) || !Object.keys(catalog.templates).length || !isRecord(catalog.default_by_motion) ||
    !Array.isArray(catalog.mesh_generation_verified_pages)) throw new Error("Invalid battle template catalog.");
  const { layout } = catalog;
  if (!isRecord(layout) || layout.order !== "row-major" || !natural(layout.columns) || !natural(layout.rows) ||
    !layout.columns || !layout.rows || !integers(layout.sheet, 2) || !integers(layout.cell, 2) ||
    !layout.cell.every((n) => n > 0) || layout.columns * layout.cell[0] !== layout.sheet[0] ||
    layout.rows * layout.cell[1] !== layout.sheet[1]) throw new Error("Invalid battle template page layout.");

  for (const [id, template] of Object.entries(catalog.templates)) validateTemplate(id, template, layout);
  const pages = new Set(Object.values(catalog.templates).flatMap((template) => template.pages));
  if (!Object.values(catalog.default_by_motion).every((id) => Object.hasOwn(catalog.templates, id)) ||
    !catalog.mesh_generation_verified_pages.every((file) => pages.has(file))) {
    throw new Error("Invalid battle template or page lookup.");
  }
  return catalog;
}

export function battleTemplateFormat(templateId?: string): "legacy" | "4x4" {
  return templateId?.endsWith("_4x4") ? "4x4" : "legacy";
}

export async function loadBattleCatalog(root: string, format: "legacy" | "4x4" = "legacy"): Promise<BattleCatalog> {
  const file = format === "4x4" ? "catalog-4x4.json" : "catalog.json";
  const data = readRequired(root, join(root, templateDirectory, file), MAX_REFERENCE_BYTES);
  return validateBattleCatalog(JSON.parse(data.toString("utf8")));
}

export function battlePagePath(manifestPath: string): string {
  return `${templateDirectory}/${manifestPath}`;
}

export async function loadBattlePage(root: string, templateId: string, pageIndex: number, selected?: BattleCatalog): Promise<BattlePage> {
  const catalog = selected ?? await loadBattleCatalog(root, battleTemplateFormat(templateId));
  if (!Object.hasOwn(catalog.templates, templateId)) throw new Error(`Unknown battle template: ${templateId}.`);
  const template = catalog.templates[templateId];
  if (!natural(pageIndex) || pageIndex >= template.pages.length) {
    throw new Error(`Battle template ${templateId} has no page ${pageIndex}.`);
  }
  const path = battlePagePath(template.pages[pageIndex]);
  const png = readRequired(root, join(root, path), MAX_REFERENCE_BYTES);
  let image: PngImage;
  try {
    image = decodePng(png);
  } catch (cause) {
    throw new Error(`Invalid battle reference PNG: ${path}.`, { cause });
  }
  const { width, height } = image;
  if (width !== catalog.layout.sheet[0] || height !== catalog.layout.sheet[1]) {
    throw new Error(`Battle reference PNG does not match the catalog dimensions: ${path}.`);
  }
  const slots = template.slots.map((slot, index) => ({ ...slot, slot: index }))
    .filter(({ page }) => page === pageIndex).sort((a, b) => a.cell - b.cell);
  return { catalog, templateId, template, pageIndex, path, png, slots };
}

export function validateBattleReleaseFrame(template: BattleTemplate, value: number): number {
  if (!natural(value) || value >= template.clips.release_forward.frames.length) throw new Error("INVALID_RELEASE_REGISTER_FRAME");
  return value;
}

export function markBattleReleaseFrame(page: BattlePage, frame: number): Buffer {
  const { template, catalog } = page;
  if (page.pageIndex !== 0 || frame === template.release_register_frame) return page.png;
  const image = decodePng(page.png);
  const [width, height] = catalog.layout.cell;
  const markerSize = 36;
  const markerArea = (index: number): ArtCrop => [
    index % catalog.layout.columns * width + 328,
    Math.floor(index / catalog.layout.columns) * height + 204,
    markerSize, markerSize,
  ];
  const original = markerArea(template.release_register_frame);
  const target = markerArea(validateBattleReleaseFrame(template, frame));
  const marker = cropPixels(image, original);
  const empty = newImage(markerSize, markerSize);
  empty.rgba.fill(255);
  blitNearest(image, empty, original[0], original[1], 1);
  blitNearest(image, marker, target[0], target[1], 1);
  return encodePng(image);
}

export function validateBattleColors(colors: readonly string[], chromaKey?: string) {
  const palette = normalizePalette(colors);
  return { palette, ...validateChromaKey(chromaKey ?? selectStaticChromaKey(palette), palette) };
}

interface BattleCheckOptions {
  page: BattlePage;
  palette: readonly string[];
  chromaKey?: string;
}

interface AlphaCounts {
  opaque: number;
  transparent: number;
  partial: number;
}

interface FrameCheck {
  slot: number;
  cell: number;
  alpha: AlphaCounts;
  paletteMismatches: number;
}

function emptyAlpha(): AlphaCounts {
  return { opaque: 0, transparent: 0, partial: 0 };
}

function inspectBattlePage(page: BattlePage, image: PngImage, palette: readonly string[]) {
  const { columns, rows } = page.catalog.layout;
  const [width, height] = page.template.frame_size;
  const size: ArtSize = [image.width, image.height];
  const errors: string[] = [], frames: FrameCheck[] = [];
  const alpha = emptyAlpha();
  let paletteMismatches = 0;
  if (image.width !== width * columns || image.height !== height * rows) {
    errors.push(`Battle page requires a ${width * columns}x${height * rows} PNG.`);
    return { ok: false, errors, size, paletteMismatches, alpha, frames };
  }
  const allowed = new Set(palette.map((color) => Number.parseInt(color.slice(1), 16)));
  const slotsByCell = new Map(page.slots.map(({ slot, cell }) => [cell, slot]));
  for (let cell = 0; cell < columns * rows; cell++) {
    const slot = slotsByCell.get(cell);
    const counts = emptyAlpha();
    let cellMismatches = 0;
    const x = cell % columns * width, y = Math.floor(cell / columns) * height;
    for (let row = y; row < y + height; row++) {
      const start = 4 * (row * image.width + x);
      for (let offset = start; offset < start + width * 4; offset += 4) {
        const opacity = image.rgba[offset + 3];
        if (opacity === 0) {
          counts.transparent++;
          continue;
        }
        if (opacity === 255) counts.opaque++;
        else counts.partial++;
        if (!allowed.has(image.rgba.readUIntBE(offset, 3))) cellMismatches++;
      }
    }
    const hasPixels = counts.opaque + counts.partial > 0;
    if (slot === undefined) {
      if (hasPixels) errors.push(`Unused cell ${cell} must be transparent.`);
    } else {
      if (!hasPixels) errors.push(`Battle cell ${cell} (slot ${slot}) is empty.`);
      frames.push({ slot, cell, alpha: counts, paletteMismatches: cellMismatches });
    }
    alpha.opaque += counts.opaque;
    alpha.transparent += counts.transparent;
    alpha.partial += counts.partial;
    paletteMismatches += cellMismatches;
  }
  if (alpha.partial) errors.push(`Battle page has ${alpha.partial} pixels with partial alpha.`);
  if (paletteMismatches) errors.push(`Battle page has ${paletteMismatches} visible pixels outside the palette.`);
  return { ok: errors.length === 0, errors, size, paletteMismatches, alpha, frames };
}

export function checkBattlePage({ page, png, palette: colors, chromaKey }: BattleCheckOptions & { png: Buffer }) {
  const { palette } = validateBattleColors(colors, chromaKey);
  return inspectBattlePage(page, decodePng(png), palette);
}

function battleMapping(page: BattlePage, rawSize: ArtSize) {
  const referenceSize = page.catalog.layout.sheet;
  const [width, height] = rawSize;
  const [refWidth, refHeight] = referenceSize;
  const canvasScale = width / refWidth;
  const scale = page.template.scale * canvasScale;
  const slots = page.slots.map(({ slot, cell, reference_crop: [x, y, w, h] }) => {
    const map = (coordinate: number) => coordinate * width / refWidth;
    const crop: ArtCrop = [map(x), map(y), map(w), map(h)];
    return { slot, cell, crop };
  });
  if (width * refHeight !== height * refWidth || scale < 1 || !slots.every(({ crop }) => validCrop(crop, rawSize))) {
    throw new Error(`The raw ${rawSize.join("x")} PNG cannot map battle page ${page.pageIndex} to exact pixel crops on the ${referenceSize.join("x")} reference.`);
  }
  return { rawSize, referenceSize, canvasScale, scale, slots };
}

export async function processBattlePage(options: BattleCheckOptions & { source: Buffer; signal?: AbortSignal }) {
  const { page, source, signal } = options;
  signal?.throwIfAborted();
  const { palette, chromaKey, isBackground } = validateBattleColors(options.palette, options.chromaKey);
  const input = decodePng(source);
  const mapping = battleMapping(page, [input.width, input.height]);
  const [width, height] = page.template.frame_size;
  const { columns, rows } = page.catalog.layout;
  const atlas = newImage(width * columns, height * rows);
  for (const { cell, crop } of mapping.slots) {
    signal?.throwIfAborted();
    let frame = cropPixels(input, crop);
    cleanAlpha(frame, true, isBackground);
    if (!frame.rgba.some((value) => value !== 0)) continue;
    frame = await unfakePixels(frame, mapping.scale, palette, signal);
    cleanAlpha(frame, true);
    if (frame.width !== width || frame.height !== height) {
      throw new Error(`Battle cell ${cell} did not downscale to ${width}x${height}.`);
    }
    blitNearest(atlas, frame, cell % columns * width, Math.floor(cell / columns) * height, 1);
  }
  return { png: encodePng(atlas), check: inspectBattlePage(page, atlas, palette), mapping, palette, chromaKey };
}
