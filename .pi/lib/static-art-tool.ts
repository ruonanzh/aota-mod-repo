import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_IMAGE_PIXELS, decodePng, readPngSize } from "./art-png.ts";
import { askMeshyPermission, getMeshyConfig, type MeshySettings } from "./meshy.ts";
import { MeshyImageError, requestMeshyImage, validMeshyTaskId } from "./meshy-image.ts";
import { pathStat, relativeWithin, resolveModDir } from "./mod-identity.ts";
import {
  STATIC_ART_TYPES, checkStatic, createPaletteSwatch, enlargePng, getStaticSpec, listStaticReferences,
  normalizePalette, padComparison, prepareStaticReference, processStatic, referenceGeometry, selectStaticChromaKey, validateStaticColors,
  type ArtCrop, type ArtSize, type StaticArtType, type StaticCheck, type StaticGeometry,
} from "./static-art.ts";

type Action = "refs" | "generate" | "process" | "check";
type Context = Pick<ExtensionContext, "cwd" | "hasUI" | "modelRegistry" | "sessionManager" | "ui">;
type SettingsSource = Pick<ExtensionAPI, "getSettings">;
type ConsentDialog = { title: string; message: string };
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
  identity?: string;
  reference?: string;
  taskId?: string;
};

type Recipe = Options & {
  type: StaticArtType;
  palette?: string[];
  geometry?: StaticGeometry;
  reference?: string;
};

type GenerationRecipe = Recipe & {
  version: 1;
  region: MeshySettings["region"];
  prompt: string;
  aspectRatio: string;
  background: "opaque" | "transparent";
};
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
  comparison?: ArtFile;
  raw?: ArtFile;
  source?: ArtFile;
  sourceSize: ArtSize;
  taskId?: string;
  check: StaticCheck;
  mapping: Processing["mapping"];
  rawReference?: Processing["rawReference"];
  code?: "CHECK_FAILED";
  artifacts: ArtFile[];
};
type Failure = { action: "generate" | "process"; ok: false; type: StaticArtType; code: string; reason?: string; taskId?: string; raw?: ArtFile };
export type StaticArtResult = ReferencesResult | CheckResult | AssetResult | Failure;

const REPOSITORY = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
const MAX_REFERENCE_BYTES = 20_000_000;
const MAX_LOCAL_PNG_BYTES = 128 * 1024 * 1024;
const MAX_METADATA_BYTES = 64 * 1024;
const JOB_PREFIX = "static-art-";
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const activeJobs = new Set<string>();

function invalidPath(): never {
  throw new Error("INVALID_PATH");
}

function pathParts(input: string): string[] {
  if (typeof input !== "string") invalidPath();
  const parts = input.split(/[\\/]/);
  if (parts.some((part) => !part || part === "." || part === ".." || /[<>:"|?*\x00-\x1f]|[. ]$/.test(part) ||
    /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))) invalidPath();
  return parts;
}

function portablePath(root: string, path: string): string {
  const relative = relativeWithin(root, path);
  if (!relative) invalidPath();
  return relative.split(sep).join("/");
}

/** lstat every path component, including the leaf, before touching a file. */
function checkedPath(root: string, path: string, kind: "file" | "directory") {
  if (!pathStat(root)?.isDirectory()) invalidPath();
  const parts = pathParts(portablePath(root, path));
  let current = root;
  let stat = null;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    stat = pathStat(current);
    if (!stat) return null;
    const last = index === parts.length - 1;
    if (last && kind === "file" ? !stat.isFile() : !stat.isDirectory()) invalidPath();
  }
  return stat;
}

function readChecked(root: string, path: string, limit = MAX_LOCAL_PNG_BYTES): Buffer | undefined {
  const stat = checkedPath(root, path, "file");
  if (!stat) return undefined;
  if (stat.size > limit) throw new Error("INPUT_TOO_LARGE");
  return readFileSync(path);
}

function readRequired(root: string, path: string, limit?: number): Buffer {
  const bytes = readChecked(root, path, limit);
  if (!bytes) throw new Error("INPUT_NOT_FOUND");
  return bytes;
}

/** Publish a complete file once. A retrieval may reuse a byte-identical artifact. */
function publish(root: string, path: string, bytes: Buffer): void {
  const previous = readChecked(root, path);
  if (previous) {
    if (!previous.equals(bytes)) throw new Error("OUTPUT_CONFLICT");
    return;
  }
  const parent = dirname(path);
  if (!checkedPath(root, parent, "directory")) invalidPath();
  const temp = join(parent, `${randomUUID()}.tmp`);
  writeFileSync(temp, bytes, { flag: "wx", flush: true });
  try {
    if (!checkedPath(root, parent, "directory")) invalidPath();
    linkSync(temp, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (!readChecked(root, path)?.equals(bytes)) throw new Error("OUTPUT_CONFLICT");
  } finally {
    if (checkedPath(root, temp, "file")) unlinkSync(temp);
  }
}

function findBoundMod(ctx: Context, workspace: string, params: StaticArtParams): string {
  const entries = ctx.sessionManager.getEntries();
  if (entries.some((entry) => entry.type === "custom" && entry.customType === "game-helper")) {
    throw new Error("HELPER_READ_ONLY");
  }
  const entry = entries.findLast((entry) => entry.type === "custom" && entry.customType === "mod");
  const binding = entry?.type === "custom" ? (entry.data as { modPath?: string } | undefined)?.modPath : undefined;
  if (!binding) throw new Error("NO_BOUND_MOD");
  const bound = resolveModDir(ctx.cwd, binding, true);
  if (params.modDir !== undefined) {
    const requested = resolveModDir(workspace, join(...pathParts(params.modDir)), true);
    if (requested !== bound) throw new Error("WRONG_MOD");
  }
  if (!checkedPath(workspace, bound, "directory")) invalidPath();
  return bound;
}

function modFile(workspace: string, mod: string, input: string, extension?: string): string {
  const path = join(workspace, ...pathParts(input));
  if (!relativeWithin(mod, path) || (extension && !path.toLowerCase().endsWith(extension))) invalidPath();
  return path;
}

function jobPath(workspace: string, mod: string, name: string | undefined): string {
  if (!name || !NAME_PATTERN.test(name)) throw new Error("INVALID_NAME");
  const job = join(mod, ".preview", JOB_PREFIX + name);
  checkedPath(workspace, job, "directory");
  return job;
}

function reserveJob(workspace: string, job: string): boolean {
  const preview = dirname(job);
  if (!checkedPath(workspace, preview, "directory")) mkdirSync(preview, { recursive: true });
  if (!checkedPath(workspace, preview, "directory")) invalidPath();
  try {
    mkdirSync(job);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (!checkedPath(workspace, job, "directory")) invalidPath();
    return false;
  }
}

function getPalette(workspace: string, mod: string, input: StaticArtParams["palette"]): string[] | undefined {
  if (input === undefined) return undefined;
  const palette = typeof input === "string"
    ? readRequired(workspace, modFile(workspace, mod, input), MAX_METADATA_BYTES).toString("utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    : input;
  return normalizePalette(palette);
}

function getRecipe(params: StaticArtParams, palette: string[] | undefined): Recipe {
  const { type, size, crop, scale, outline, chromaKey, reference } = params;
  if (crop !== undefined && (!Array.isArray(crop) || crop.length !== 4 || !crop.every(Number.isSafeInteger) ||
    crop[0] < 0 || crop[1] < 0 || crop[2] < 1 || crop[3] < 1)) throw new Error("INVALID_CROP");
  if (scale !== undefined && (!Number.isFinite(scale) || scale < 1)) throw new Error("INVALID_SCALE");
  validateStaticColors({ type, palette, outline, chromaKey });
  return { type, size, crop, scale, outline, chromaKey, reference, palette };
}

function readTaskId(workspace: string, job: string): string | undefined {
  const saved = readChecked(workspace, join(job, "task-id.txt"), 256)?.toString("utf8").trim();
  if (saved !== undefined && !validMeshyTaskId(saved)) throw new Error("INVALID_TASK_RECEIPT");
  return saved;
}

function readRecipe(workspace: string, job: string): GenerationRecipe | undefined {
  const data = readChecked(workspace, join(job, "task.json"), MAX_METADATA_BYTES);
  if (!data) return undefined;
  const stored = JSON.parse(data.toString("utf8")) as GenerationRecipe | null;
  if (!stored || stored.version !== 1 || !STATIC_ART_TYPES.includes(stored.type) || !["cn", "global"].includes(stored.region) || typeof stored.prompt !== "string") {
    throw new Error("INVALID_TASK_RECEIPT");
  }
  getStaticSpec(stored.type, stored.size);
  const palette = stored.palette === undefined ? undefined : normalizePalette(stored.palette);
  const { version, region, prompt, geometry, aspectRatio, background } = stored;
  return { ...getRecipe({ ...stored, action: "generate" }, palette), version, region, prompt, geometry, aspectRatio, background };
}

function prepareImage(bytes: Buffer): Buffer {
  const { width, height } = decodePng(bytes);
  const scale = Math.ceil(32 / Math.min(width, height));
  return scale > 1 ? enlargePng(bytes, scale) : bytes;
}

function imageUri(bytes: Buffer): string {
  if (bytes.length > MAX_REFERENCE_BYTES) throw new Error("REFERENCE_TOO_LARGE");
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

async function getStyle(type: StaticArtType, reference: string | undefined) {
  if (reference === undefined) return undefined;
  const available = await listStaticReferences(REPOSITORY, type);
  const selected = available.find((ref) => ref.id === reference || ref.path === reference);
  if (!selected) throw new Error("INVALID_REFERENCE");
  return { bytes: readRequired(REPOSITORY, join(REPOSITORY, ...pathParts(selected.path)), MAX_REFERENCE_BYTES), size: selected.size };
}

async function prepareGeneration(workspace: string, mod: string, params: StaticArtParams, recipe: Recipe) {
  if (!params.prompt?.trim() || Buffer.byteLength(params.prompt) > MAX_METADATA_BYTES / 2) throw new Error("INVALID_PROMPT");
  const selected = await getStyle(recipe.type, params.reference);
  if (recipe.type === "zodiac_portrait" && selected && recipe.size === undefined) recipe.size = selected.size;
  const spec = getStaticSpec(recipe.type, recipe.size);
  const style = selected?.bytes;
  if (spec.needsStyleReference && !style) throw new Error("REFERENCE_REQUIRED");
  if (spec.needsStyleReference && !recipe.palette) throw new Error("PALETTE_REQUIRED");
  const grid = style && prepareStaticReference(style, spec.canvas);
  const swatch = recipe.palette && createPaletteSwatch(recipe.palette);
  const identity = params.identity && prepareImage(readRequired(workspace, modFile(workspace, mod, params.identity, ".png"), MAX_REFERENCE_BYTES));
  const uploads = [grid?.png, swatch, identity].filter((bytes): bytes is Buffer => Buffer.isBuffer(bytes)).map(imageUri);
  const geometry = grid && recipe.crop === undefined && recipe.scale === undefined &&
    grid.geometry.size.every((value, index) => value === spec.size[index]) ? grid.geometry : undefined;
  return { recipe, spec, style, grid, swatch, identity, uploads, prompt: params.prompt, geometry };
}

function saveGeneration(workspace: string, job: string, recipe: GenerationRecipe, prepared: Awaited<ReturnType<typeof prepareGeneration>>) {
  const metadata = Buffer.from(JSON.stringify(recipe, null, 2) + "\n");
  if (metadata.byteLength > MAX_METADATA_BYTES) throw new Error("METADATA_TOO_LARGE");
  if (prepared.style) publish(workspace, join(job, "style.png"), prepared.style);
  if (prepared.grid) publish(workspace, join(job, "style-grid.png"), prepared.grid.png);
  if (prepared.swatch) publish(workspace, join(job, "palette.png"), prepared.swatch);
  if (recipe.palette) publish(workspace, join(job, "palette.txt"), Buffer.from(recipe.palette.join("\n") + "\n"));
  if (prepared.identity) publish(workspace, join(job, "identity.png"), prepared.identity);
  publish(workspace, join(job, "task.json"), metadata);
}

async function finishAsset(
  workspace: string, job: string, action: AssetResult["action"], recipe: Recipe, input: Buffer,
  style: Buffer | undefined, source: ArtFile, taskId: string | undefined, signal?: AbortSignal,
): Promise<AssetResult | Failure> {
  signal?.throwIfAborted();
  const { width, height } = readPngSize(input);
  const sourceSize: ArtSize = [width, height];
  const { png, check, mapping, rawReference } = await processStatic({ ...recipe, source: input, signal });
  signal?.throwIfAborted();
  const comparisonSize = style && readPngSize(style);
  const previewPixels = (check.size[0] + (comparisonSize ? comparisonSize.width + 2 : 0)) *
    Math.max(check.size[1], comparisonSize?.height ?? 0);
  const previewScale = Math.min(8, Math.max(1, Math.floor(Math.sqrt(MAX_IMAGE_PIXELS / previewPixels))));
  const previewBytes = padComparison(png, style, previewScale);
  const comparisonBytes = style && padComparison(png, style);
  if (action === "process" && !reserveJob(workspace, job)) return failure(action, recipe.type, "OUTPUT_EXISTS");
  const path = join(job, "asset.png");
  const preview = join(job, "preview.png");
  const comparison = comparisonBytes ? join(job, "comparison-1x.png") : undefined;
  publish(workspace, path, png);
  publish(workspace, preview, previewBytes);
  if (comparison && comparisonBytes) publish(workspace, comparison, comparisonBytes);
  const metadata = join(job, "result.json");
  publish(workspace, metadata, Buffer.from(JSON.stringify({ source, sourceSize, previewScale, taskId, recipe, mapping, rawReference, check }, null, 2) + "\n"));
  const raw = action === "generate" ? source : undefined;
  const jobArtifacts = action === "generate" ? ["raw.png", "task.json", "task-id.txt", "style.png", "style-grid.png", "palette.txt", "palette.png", "identity.png"] : [];
  return {
    action, type: recipe.type, ok: check.ok, code: check.ok ? undefined : "CHECK_FAILED", path: portablePath(workspace, path),
    preview: portablePath(workspace, preview), comparison: comparison && portablePath(workspace, comparison), raw,
    taskId, source, sourceSize, check, mapping, rawReference, artifacts: [path, preview, comparison, metadata,
      ...jobArtifacts.map((name) => join(job, name)).filter((file) => checkedPath(workspace, file, "file")),
    ].filter((entry): entry is string => entry !== undefined)
      .map((entry) => portablePath(workspace, entry)),
  };
}

function failure(action: Failure["action"], type: StaticArtType, code: string, taskId?: string, raw?: ArtFile, reason?: string): Failure {
  return { action, type, ok: false, code, taskId, raw, reason };
}

function failureCode(error: unknown, fallback: string, signal?: AbortSignal): string {
  if (signal?.aborted) return "CANCELLED";
  if (error instanceof MeshyImageError) return error.code;
  if (error instanceof Error) {
    const code = error.message.match(/^[A-Z][A-Z0-9_]+(?=:|$)/)?.[0];
    if (code) return code;
  }
  return fallback;
}

function failureReason(error: unknown): string | undefined {
  if (error instanceof MeshyImageError) return error.message;
  if (error instanceof Error && /^(The raw |Supply an in-bounds crop|The crop requires a scale )/.test(error.message)) return error.message;
  return undefined;
}

async function generate(
  pi: SettingsSource, ctx: Context, workspace: string, mod: string, job: string,
  params: StaticArtParams, signal: AbortSignal | undefined, dialog: ConsentDialog,
): Promise<AssetResult | Failure> {
  let taskId = params.taskId;
  if (taskId !== undefined && !validMeshyTaskId(taskId)) throw new Error("INVALID_TASK_ID");
  if (taskId && [params.prompt, params.palette, params.size, params.crop, params.scale, params.outline,
    params.chromaKey, params.identity, params.reference].some((value) => value !== undefined)) throw new Error("INVALID_RESUME_OPTIONS");
  if (params.source !== undefined) throw new Error("INVALID_GENERATE_SOURCE");
  const alreadyExists = checkedPath(workspace, job, "directory");
  const failureFor = (code: string, raw?: ArtFile, reason?: string) => failure("generate", params.type, code, taskId, raw, reason);
  if (activeJobs.has(job)) return failureFor("OUTPUT_BUSY");
  if (!taskId && alreadyExists) {
    taskId = readTaskId(workspace, job);
    return failureFor(taskId ? "EXISTING_TASK" : "OUTPUT_EXISTS");
  }
  let recipe: GenerationRecipe | undefined;
  let prepared: Awaited<ReturnType<typeof prepareGeneration>> | undefined;
  let prior: string | undefined;
  if (taskId) {
    recipe = readRecipe(workspace, job);
    if (!recipe) return failureFor("MISSING_TASK_RECEIPT");
    prior = readTaskId(workspace, job);
    if (recipe.type !== params.type || (prior && prior !== taskId)) throw new Error("TASK_MISMATCH");
  } else {
    prepared = await prepareGeneration(workspace, mod, params, getRecipe(params, getPalette(workspace, mod, params.palette)));
  }

  if (activeJobs.has(job)) return failureFor("OUTPUT_BUSY");
  activeJobs.add(job);
  const rawPath = join(job, "raw.png");
  let raw: Buffer | undefined;
  try {
    if (signal?.aborted) return failureFor("CANCELLED");
    if (prepared) {
      if (!reserveJob(workspace, job)) {
        taskId = readTaskId(workspace, job);
        return failureFor(taskId ? "EXISTING_TASK" : "OUTPUT_EXISTS");
      }
    }
    try {
      if (prior && taskId === prior) raw = readChecked(workspace, rawPath);
      if (!raw) {
        const config = await getMeshyConfig(pi, ctx);
        if (recipe && recipe.region !== config.region) return failureFor("TASK_REGION_MISMATCH");
        if (prepared) {
          const approved = await askMeshyPermission(ctx, config, { ...dialog, signal });
          if (!approved || signal?.aborted) return failureFor(signal?.aborted ? "CANCELLED" : "CREDIT_DECLINED");
          recipe = {
            ...prepared.recipe, version: 1, region: config.region,
            prompt: prepared.prompt, geometry: prepared.geometry, aspectRatio: prepared.spec.aspectRatio,
            background: prepared.recipe.chromaKey ? "opaque" : prepared.spec.background,
          };
          saveGeneration(workspace, job, recipe, prepared);
        }
        const receipt = join(job, "task-id.txt");
        raw = await requestMeshyImage({
          baseUrl: config.baseUrl, apiKey: config.apiKey, prompt: prepared?.prompt, refs: prepared?.uploads,
          aspectRatio: recipe?.aspectRatio, background: recipe?.background, taskId, signal,
          recordTask: async (id) => {
            taskId = id;
            publish(workspace, receipt, Buffer.from(`${id}\n`));
          },
        });
        try {
          decodePng(raw);
          publish(workspace, rawPath, raw);
        } catch (error) {
          raw = undefined;
          return failureFor(failureCode(error, "BAD_DOWNLOAD", signal), undefined, failureReason(error));
        }
      }
    } finally {
      if (prepared && checkedPath(workspace, job, "directory") && !readChecked(workspace, join(job, "task.json"), MAX_METADATA_BYTES)) {
        try { rmdirSync(job); } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOTEMPTY") throw error;
        }
      }
    }
    if (!recipe) throw new Error("INVALID_TASK_RECEIPT");
    const style = readChecked(workspace, join(job, "style.png"));
    return await finishAsset(workspace, job, "generate", recipe, raw, style, portablePath(workspace, rawPath), taskId, signal);
  } catch (error) {
    return failureFor(failureCode(error, recipe ? "PROCESS_FAILED" : "GENERATION_FAILED", signal), raw && portablePath(workspace, rawPath), failureReason(error));
  } finally {
    activeJobs.delete(job);
  }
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
  const style = params.reference !== undefined ? (await getStyle(recipe.type, params.reference))?.bytes
    : original ? readChecked(workspace, join(originalJob, "style.png")) : undefined;
  if (signal?.aborted) return failure("process", recipe.type, "CANCELLED");
  if (checkedPath(workspace, job, "directory")) return failure("process", recipe.type, "OUTPUT_EXISTS");
  try {
    return await finishAsset(workspace, job, "process", recipe, input, style, portablePath(workspace, source), undefined, signal);
  } catch (error) {
    return failure("process", recipe.type, failureCode(error, "PROCESS_FAILED", signal), undefined, undefined, failureReason(error));
  }
}

export async function runStaticArtTool(
  pi: SettingsSource, ctx: Context, params: StaticArtParams, signal: AbortSignal | undefined, dialog: ConsentDialog,
): Promise<StaticArtResult> {
  if (!STATIC_ART_TYPES.includes(params.type)) throw new Error("INVALID_TYPE");
  const spec = getStaticSpec(params.type, params.size);
  if (params.action === "refs") {
    const available = await listStaticReferences(REPOSITORY, params.type);
    const references = available.map((ref) => ({ ...ref, geometry: referenceGeometry(ref.size, spec.canvas) }));
    let palette: readonly string[] | undefined;
    if (typeof params.palette === "string") {
      const workspace = realpathSync(ctx.cwd);
      palette = getPalette(workspace, findBoundMod(ctx, workspace, params), params.palette);
    } else {
      palette = params.palette;
    }
    const suggestedChromaKey = spec.background === "transparent" ? selectStaticChromaKey(palette) : undefined;
    return { action: "refs", ok: true, type: params.type, spec, references, suggestedChromaKey };
  }
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  if (params.action === "generate") return generate(pi, ctx, workspace, mod, jobPath(workspace, mod, params.name), params, signal, dialog);
  if (params.action !== "check" && params.action !== "process") throw new Error("INVALID_ACTION");
  if (!params.source) throw new Error("SOURCE_REQUIRED");
  const source = modFile(workspace, mod, params.source, ".png");
  const input = readRequired(workspace, source);
  const recipe = getRecipe(params, getPalette(workspace, mod, params.palette));
  if (params.action === "check") {
    const check = checkStatic(input, recipe);
    return { action: "check", ok: check.ok, type: params.type, source: portablePath(workspace, source), check, code: check.ok ? undefined : "CHECK_FAILED" };
  }
  return processLocal(workspace, jobPath(workspace, mod, params.name), source, input, params, recipe, signal);
}
