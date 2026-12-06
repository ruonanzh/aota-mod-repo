import { realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { scrollMaskPng } from "./scroll-ui.ts";
import { zodiacMoveMaskPng } from "./zodiac-move-ui.ts";
import { writeGpl } from "./art-gpl.ts";
import { MAX_IMAGE_PIXELS, readPngSize } from "./art-png.ts";
import {
  ART_REPOSITORY, checkedPath, findBoundMod, getPalette, imageUri, jobPath, MAX_METADATA_BYTES, MAX_REFERENCE_BYTES,
  modFile, pathParts, portablePath, PLAYER_REFERENCE_FILES, readPlayerReference, publish, readChecked, readRequired, reserveJob,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { validMeshyTaskId } from "./meshy-image.ts";
import { failureCode, meshFailureReason, readGenerationReceipt, runPaidArtJob, type ConsentDialog, type GenerationReceipt, type PreparedArtJob } from "./paid-art-job.ts";
import {
  STATIC_ART_TYPES, checkStatic, createPaletteSwatch, getStaticSpec, listStaticReferences,
  normalizePalette, padComparison, prepareStaticReference, processStatic, referenceGeometry, selectStaticChromaKey, validateStaticColors,
  type ArtCrop, type ArtSize, type StaticArtType, type StaticCheck, type StaticGeometry,
} from "./static-art.ts";

type Action = "refs" | "generate" | "process" | "check";
type Options = { size?: ArtSize; outline?: string; chromaKey?: string; crop?: ArtCrop; scale?: number };
type ArtFile = string;

export type StaticArtParams = Options & {
  action: Action;
  type: StaticArtType;
  modDir?: string;
  name?: string;
  prompt?: string;
  palette?: string | readonly string[];
  source?: string;
  playerRef?: string;
  reference?: string;
  taskId?: string;
};

type Recipe = Options & {
  type: StaticArtType;
  palette?: string[];
  geometry?: StaticGeometry;
  reference?: string;
};

type GenerationRecipe = Recipe & GenerationReceipt;
type Processing = Awaited<ReturnType<typeof processStatic>>;
type References = Awaited<ReturnType<typeof listStaticReferences>>;
type ReferencesResult = {
  action: "refs";
  ok: true;
  type: StaticArtType;
  spec: ReturnType<typeof getStaticSpec>;
  suggestedChromaKey?: string;
  references: Array<References[number] & { geometry: StaticGeometry }>;
};
type CheckResult = { action: "check"; ok: boolean; type: StaticArtType; source: ArtFile; check: StaticCheck; code?: "CHECK_FAILED" };
type AssetResult = {
  action: "generate" | "process";
  ok: boolean;
  type: StaticArtType;
  path: ArtFile;
  preview: ArtFile;
  palettePath?: ArtFile;
  comparison?: ArtFile;
  raw?: ArtFile;
  source?: ArtFile;
  sourceSize: ArtSize;
  taskId?: string;
  check: StaticCheck;
  mapping: Processing["mapping"];
  rawReference?: Processing["rawReference"];
  trimmedBasePixels?: number;
  hardTrimmedPixels?: number;
  code?: "CHECK_FAILED";
  artifacts: ArtFile[];
};
type Failure = { action: "generate" | "process"; ok: false; type: StaticArtType; code: string; reason?: string; taskId?: string; raw?: ArtFile };
export type StaticArtResult = ReferencesResult | CheckResult | AssetResult | Failure;

const JOB_PREFIX = "static-art-";

function getRecipe(params: StaticArtParams, palette: string[] | undefined): Recipe {
  const { type, size, crop, scale, outline, chromaKey, reference } = params;
  if (crop !== undefined && (!Array.isArray(crop) || crop.length !== 4 || !crop.every(Number.isSafeInteger) ||
    crop[0] < 0 || crop[1] < 0 || crop[2] < 1 || crop[3] < 1)) throw new Error("INVALID_CROP");
  if (scale !== undefined && (!Number.isFinite(scale) || scale < 1)) throw new Error("INVALID_SCALE");
  validateStaticColors({ type, palette, outline, chromaKey });
  return { type, size, crop, scale, outline, chromaKey, reference, palette };
}

function readRecipe(workspace: string, job: string): GenerationRecipe | undefined {
  const stored = readGenerationReceipt(workspace, job) as GenerationRecipe | undefined;
  if (!stored) return undefined;
  if (!STATIC_ART_TYPES.includes(stored.type)) throw new Error("INVALID_TASK_RECEIPT");
  getStaticSpec(stored.type, stored.size);
  const palette = stored.palette === undefined ? undefined : normalizePalette(stored.palette);
  const { version, region, prompt, geometry, aspectRatio, background } = stored;
  return { ...getRecipe({ ...stored, action: "generate" }, palette), version, region, prompt, geometry, aspectRatio, background };
}

async function getStyle(type: StaticArtType, reference: string | undefined) {
  if (reference === undefined) return undefined;
  const available = await listStaticReferences(ART_REPOSITORY, type);
  const selected = available.find((ref) => ref.id === reference || ref.path === reference);
  if (!selected) throw new Error("INVALID_REFERENCE");
  return { bytes: readRequired(ART_REPOSITORY, join(ART_REPOSITORY, ...pathParts(selected.path)), MAX_REFERENCE_BYTES), size: selected.size, pool: selected.pool };
}

function setPortraitSize(recipe: Recipe, referenceSize?: ArtSize) {
  if (recipe.type !== "zodiac_portrait" || !referenceSize) return;
  if (recipe.size?.some((value, index) => value !== referenceSize[index])) {
    throw new Error("REFERENCE_SIZE_MISMATCH");
  }
  recipe.size = referenceSize;
}

async function prepareGeneration(workspace: string, mod: string, params: StaticArtParams): Promise<PreparedArtJob<GenerationRecipe>> {
  if (!params.prompt?.trim() || Buffer.byteLength(params.prompt) > MAX_METADATA_BYTES / 2) throw new Error("INVALID_PROMPT");
  if (params.playerRef !== undefined) {
    if (params.type === "scroll") throw new Error("SCROLL_PLAYER_REF_UNSUPPORTED: Omit playerRef. Scroll generation supplies the game clip mask.");
    if (params.type === "upgrade") throw new Error("UPGRADE_PLAYER_REF_UNSUPPORTED: Omit playerRef for Upgrade generation.");
    if (params.type === "zodiac_move") throw new Error("ZODIAC_MOVE_PLAYER_REF_UNSUPPORTED: Omit playerRef. Zodiac Move generation supplies the game clip mask.");
  }
  const selected = await getStyle(params.type, params.reference);
  const commonScroll = selected?.pool === "common";
  if (commonScroll && params.palette !== undefined) {
    throw new Error("COMMON_SCROLL_PALETTE_UNSUPPORTED: Omit palette for a common Scroll. Use the subject prompt for requested colors.");
  }
  const recipe = getRecipe(params, getPalette(workspace, mod, params.palette));
  setPortraitSize(recipe, selected?.size);
  const spec = getStaticSpec(recipe.type, recipe.size);
  const style = selected?.bytes;
  if (spec.needsStyleReference && !style) throw new Error("REFERENCE_REQUIRED");
  if (spec.needsStyleReference && !commonScroll && !recipe.palette) throw new Error("PALETTE_REQUIRED");
  const grid = style && prepareStaticReference(style, spec.canvas);
  const swatch = recipe.palette && createPaletteSwatch(recipe.palette);
  const identity = readPlayerReference(workspace, mod, params.playerRef);
  const clip = recipe.type === "scroll" ? scrollMaskPng() : recipe.type === "zodiac_move" ? zodiacMoveMaskPng() : undefined;
  const clipGuide = clip && prepareStaticReference(clip, spec.canvas).png;
  const uploads = [grid?.png, swatch, clipGuide ?? identity?.bytes].filter((bytes): bytes is Buffer => Buffer.isBuffer(bytes)).map(imageUri);
  const geometry = grid && recipe.crop === undefined && recipe.scale === undefined &&
    grid.geometry.size.every((value, index) => value === spec.size[index]) ? grid.geometry : undefined;
  const prompt = params.prompt;
  const files = [
    { name: "style.png", bytes: style },
    { name: "style-grid.png", bytes: grid?.png },
    { name: "palette.png", bytes: swatch },
    { name: "palette.txt", bytes: recipe.palette && Buffer.from(recipe.palette.join("\n") + "\n") },
    { name: "clip-guide.png", bytes: clipGuide },
    ...(identity ? [identity] : []),
  ].filter((file): file is { name: string; bytes: Buffer } => Buffer.isBuffer(file.bytes));
  return {
    files, uploads,
    receipt: (region) => ({
      ...recipe, version: 1, region, prompt, geometry, aspectRatio: spec.aspectRatio,
      background: recipe.chromaKey ? "opaque" : spec.background,
    }),
  };
}

async function finishAsset(
  workspace: string, job: string, action: AssetResult["action"], recipe: Recipe, input: Buffer,
  style: Buffer | undefined, source: ArtFile, taskId: string | undefined, signal?: AbortSignal,
): Promise<AssetResult | Failure> {
  signal?.throwIfAborted();
  const { width, height } = readPngSize(input);
  const sourceSize: ArtSize = [width, height];
  const exportPortraitPalette = action === "process" && (recipe.type === "champion_portrait" ||
    (recipe.type === "zodiac_portrait" && recipe.reference !== undefined));
  const path = join(job, "asset.png");
  const recordedZodiacMove = action === "generate" && recipe.type === "zodiac_move" ? readChecked(workspace, path) : undefined;
  const { png, check, mapping, rawReference, portraitPalette, trimmedBasePixels, hardTrimmedPixels } = await processStatic({
    ...recipe, source: input, signal, exportPortraitPalette, recordedZodiacMove,
  });
  signal?.throwIfAborted();
  const comparisonSize = style && readPngSize(style);
  const previewPixels = (check.size[0] + (comparisonSize ? comparisonSize.width + 2 : 0)) *
    Math.max(check.size[1], comparisonSize?.height ?? 0);
  const previewScale = Math.min(8, Math.max(1, Math.floor(Math.sqrt(MAX_IMAGE_PIXELS / previewPixels))));
  const previewBytes = padComparison(png, style, previewScale);
  const comparisonBytes = style && padComparison(png, style);
  if (action === "process" && !reserveJob(workspace, job)) return failure(action, recipe.type, "OUTPUT_EXISTS");
  const preview = join(job, "preview.png");
  const comparison = comparisonBytes ? join(job, "comparison-1x.png") : undefined;
  const palettePath = check.ok && portraitPalette?.length ? join(job, "palette.gpl") : undefined;
  publish(workspace, path, png);
  publish(workspace, preview, previewBytes);
  if (palettePath && portraitPalette) publish(workspace, palettePath, Buffer.from(writeGpl(portraitPalette)));
  if (comparison && comparisonBytes) publish(workspace, comparison, comparisonBytes);
  const metadata = join(job, "result.json");
  const paletteFile = palettePath && portablePath(workspace, palettePath);
  const record = { source, sourceSize, previewScale, taskId, recipe, mapping, rawReference, check, palettePath: paletteFile, trimmedBasePixels, hardTrimmedPixels };
  publishResult(workspace, metadata, record);
  const raw = action === "generate" ? source : undefined;
  const jobArtifacts = action === "generate" ? ["raw.png", "task.json", "task-id.txt", "style.png", "style-grid.png", "palette.txt", "palette.png", "clip-guide.png", ...PLAYER_REFERENCE_FILES] : [];
  return {
    action, type: recipe.type, ok: check.ok, code: check.ok ? undefined : "CHECK_FAILED", path: portablePath(workspace, path),
    preview: portablePath(workspace, preview), palettePath: paletteFile, comparison: comparison && portablePath(workspace, comparison), raw,
    taskId, source, sourceSize, check, mapping, rawReference, trimmedBasePixels, hardTrimmedPixels, artifacts: [path, preview, palettePath, comparison, metadata,
      ...jobArtifacts.map((name) => join(job, name)).filter((file) => checkedPath(workspace, file, "file")),
    ].filter((entry): entry is string => entry !== undefined)
      .map((entry) => portablePath(workspace, entry)),
  };
}

// Historical immutable results either omit the mask count or treat clipping as the first check error.
function publishResult(workspace: string, path: string, record: { check: StaticCheck; taskId?: string; trimmedBasePixels?: number; hardTrimmedPixels?: number }) {
  const serialize = (value: object) => Buffer.from(JSON.stringify(value, null, 2) + "\n");
  const { clippedPixels, ...previousCheck } = record.check;
  if (record.taskId && clippedPixels !== undefined) {
    const saved = readChecked(workspace, path, MAX_METADATA_BYTES);
    if (saved) {
      if (record.check.highlightCoveredPixels !== undefined && record.hardTrimmedPixels === 0) {
        const earlier = { ...record, hardTrimmedPixels: undefined };
        if (saved.equals(serialize(earlier))) return;
        const { highlightCoveredPixels: _highlight, ...legacyCheck } = record.check;
        if (saved.equals(serialize({ ...earlier, check: legacyCheck, trimmedBasePixels: undefined }))) return;
      }
      if (saved.equals(serialize({ ...record, check: previousCheck }))) return;
      if (clippedPixels > 0) {
        const errors = [`The Scroll button clips ${clippedPixels} visible pixel(s).`, ...record.check.errors];
        const oldCheck = { ...record.check, ok: false, errors };
        if (saved.equals(serialize({ ...record, check: oldCheck }))) return;
      }
    }
  }
  publish(workspace, path, serialize(record));
}

function failure(action: Failure["action"], type: StaticArtType, code: string, taskId?: string, raw?: ArtFile, reason?: string): Failure {
  return { action, type, ok: false, code, taskId, raw, reason };
}

function failureReason(error: unknown): string | undefined {
  if (error instanceof Error && /^(The raw |Supply an in-bounds crop|The crop requires a scale )/.test(error.message)) return error.message;
  return meshFailureReason(error);
}

async function generate(
  pi: ArtSettingsSource, ctx: ArtToolContext, workspace: string, mod: string, job: string,
  params: StaticArtParams, signal: AbortSignal | undefined, dialog: ConsentDialog,
): Promise<AssetResult | Failure> {
  const { taskId, type } = params;
  if (taskId !== undefined && !validMeshyTaskId(taskId)) throw new Error("INVALID_TASK_ID");
  if (taskId && [params.prompt, params.palette, params.size, params.crop, params.scale, params.outline,
    params.chromaKey, params.playerRef, params.reference].some((value) => value !== undefined)) throw new Error("INVALID_RESUME_OPTIONS");
  if (params.source !== undefined) throw new Error("INVALID_GENERATE_SOURCE");
  return runPaidArtJob({
    pi, ctx, workspace, job, taskId, signal, dialog,
    prepare: () => prepareGeneration(workspace, mod, params),
    restore: () => {
      const recipe = readRecipe(workspace, job);
      if (recipe && recipe.type !== type) throw new Error("TASK_MISMATCH");
      return recipe;
    },
    finish: async (recipe, input, raw, savedTaskId) => {
      const style = readChecked(workspace, join(job, "style.png"));
      return finishAsset(workspace, job, "generate", recipe, input, style, raw, savedTaskId, signal);
    },
    failed: ({ code, taskId: savedTaskId, raw, reason }) => failure("generate", type, code, savedTaskId, raw, reason),
    failureReason,
  });
}

async function processLocal(
  workspace: string, job: string, source: string, input: Buffer, params: StaticArtParams, recipe: Recipe, signal?: AbortSignal,
): Promise<AssetResult | Failure> {
  const originalJob = dirname(source);
  const saved = basename(source) === "raw.png" && basename(originalJob).startsWith(JOB_PREFIX) && dirname(originalJob) === dirname(job)
    ? readRecipe(workspace, originalJob)
    : undefined;
  const original = saved?.type === params.type ? saved : undefined;
  const inheritsGrid = params.crop === undefined && params.scale === undefined;
  recipe = { ...original, ...Object.fromEntries(Object.entries(recipe).filter(([, value]) => value !== undefined)) } as Recipe;
  const { type, size, palette, reference, crop, scale, outline, chromaKey } = recipe;
  // Local results carry only pixel-processing settings and reference provenance.
  recipe = { type, size, palette, reference, crop, scale, outline, chromaKey, geometry: inheritsGrid ? original?.geometry : undefined };
  if (params.crop !== undefined && params.scale === undefined) recipe.scale = undefined;
  if (params.scale !== undefined && params.crop === undefined) recipe.crop = undefined;
  if (params.size !== undefined && params.size.some((value, index) => value !== original?.size?.[index])) recipe.geometry = undefined;
  const selected = await getStyle(recipe.type, params.reference);
  const style = selected?.bytes ?? (original ? readChecked(workspace, join(originalJob, "style.png")) : undefined);
  if (signal?.aborted) return failure("process", recipe.type, "CANCELLED");
  if (checkedPath(workspace, job, "directory")) return failure("process", recipe.type, "OUTPUT_EXISTS");
  try {
    if (recipe.type === "zodiac_portrait" && selected) {
      if (recipe.size?.some((value, index) => value !== selected.size[index])) recipe.geometry = undefined;
      recipe.size = params.size;
      setPortraitSize(recipe, selected.size);
    }
    return await finishAsset(workspace, job, "process", recipe, input, style, portablePath(workspace, source), undefined, signal);
  } catch (error) {
    return failure("process", recipe.type, failureCode(error, "PROCESS_FAILED", signal), undefined, undefined, failureReason(error));
  }
}

export async function runStaticArtTool(
  pi: ArtSettingsSource, ctx: ArtToolContext, params: StaticArtParams, signal: AbortSignal | undefined, dialog: ConsentDialog,
): Promise<StaticArtResult> {
  if (!STATIC_ART_TYPES.includes(params.type)) throw new Error("INVALID_TYPE");
  const spec = getStaticSpec(params.type, params.size);
  if (params.action === "refs") {
    const available = await listStaticReferences(ART_REPOSITORY, params.type);
    const references = available.map((ref) => ({ ...ref, geometry: referenceGeometry(ref.size, spec.canvas) }));
    let palette: readonly string[] | undefined;
    if (typeof params.palette === "string") {
      const workspace = realpathSync(ctx.cwd);
      palette = getPalette(workspace, findBoundMod(ctx, workspace, params), params.palette);
    } else {
      palette = params.palette;
    }
    const suggestedChromaKey = spec.alpha !== "opaque" ? selectStaticChromaKey(palette) : undefined;
    return { action: "refs", ok: true, type: params.type, spec, references, suggestedChromaKey };
  }
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  if (params.action === "generate") return generate(pi, ctx, workspace, mod, jobPath(workspace, mod, JOB_PREFIX, params.name), params, signal, dialog);
  if (params.action !== "check" && params.action !== "process") throw new Error("INVALID_ACTION");
  if (!params.source) throw new Error("SOURCE_REQUIRED");
  const source = modFile(workspace, mod, params.source, ".png");
  const input = readRequired(workspace, source);
  const recipe = getRecipe(params, getPalette(workspace, mod, params.palette));
  if (params.action === "check") {
    if (recipe.type === "zodiac_portrait") {
      setPortraitSize(recipe, (await getStyle(recipe.type, params.reference))?.size);
    }
    const check = checkStatic(input, recipe);
    return { action: "check", ok: check.ok, type: params.type, source: portablePath(workspace, source), check, code: check.ok ? undefined : "CHECK_FAILED" };
  }
  return processLocal(workspace, jobPath(workspace, mod, JOB_PREFIX, params.name), source, input, params, recipe, signal);
}
