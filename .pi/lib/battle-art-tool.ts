import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  ART_REPOSITORY, checkedPath, findBoundMod, getPalette, imageUri, invalidPath, jobPath,
  MAX_METADATA_BYTES, MAX_REFERENCE_BYTES, modFile, portablePath, prepareImage, publish, readChecked,
  readRequired, reserveJob, type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { readPngSize } from "./art-png.ts";
import {
  battlePagePath, checkBattlePage, loadBattleCatalog, loadBattlePage, processBattlePage, validateBattleColors,
  type BattleCatalog, type BattleClip, type BattlePage, type BattleSlot, type BattleTemplate,
} from "./battle-art.ts";
import { exportBattle, requiredBattlePages } from "./battle-export.ts";
import { validMeshyTaskId } from "./meshy-image.ts";
import {
  failureCode, meshFailureReason, readGenerationReceipt, runPaidArtJob,
  type ArtJobFailure, type ConsentDialog, type GenerationReceipt, type PreparedArtJob,
} from "./paid-art-job.ts";
import { enlargePng, selectStaticChromaKey, type ArtSize } from "./static-art.ts";

type Action = "refs" | "generate" | "process" | "assemble" | "check";
export type BattleArtParams = {
  type: "battle";
  action: Action;
  modDir?: string;
  name?: string;
  template?: string;
  page?: number;
  prompt?: string;
  palette?: string | readonly string[];
  chromaKey?: string;
  playerRef?: string;
  source?: string;
  sources?: readonly string[];
  clips?: readonly string[];
  taskId?: string;
};

type BattleCheck = ReturnType<typeof checkBattlePage>;
type PageMapping = Awaited<ReturnType<typeof processBattlePage>>["mapping"];
type AssemblyCheck = { ok: boolean; errors: string[]; pages?: number[]; clips?: string[] };
type Base<A extends Action> = { type: "battle"; action: A; ok: boolean; template?: string; page?: number };
type RefSummary = {
  id: string;
  name: string;
  motion: string[];
  frameSize: ArtSize;
  pageCount: number;
  releaseRegisterFrame: number;
  clips: string[];
};
type References = Base<"refs"> & {
  ok: true;
  build: string;
  defaultByMotion: Record<string, string>;
  suggestedChromaKey: string;
  templates?: RefSummary[];
  motion?: string[];
  frameSize?: ArtSize;
  groundOrigin?: ArtSize;
  releaseRegisterFrame?: number;
  reference?: string;
  references?: string[];
  slots?: (BattleSlot & { slot: number })[];
  clips?: string[];
  requiredPages?: number[];
  clipDetails?: Record<string, BattleClip>;
};
type PageResult = Base<"generate" | "process"> & {
  template: string;
  page: number;
  path: string;
  preview: string;
  metadata: string;
  source: string;
  sourceSize: ArtSize;
  taskId?: string;
  raw?: string;
  check: BattleCheck;
  mapping: PageMapping;
  artifacts: string[];
  code?: "CHECK_FAILED";
};
type AssemblyResult = Base<"assemble"> & {
  template: string;
  path: string;
  preview: string;
  metadata: string;
  manifest: string;
  loader: string;
  sources: string[];
  check: AssemblyCheck;
  artifacts: string[];
};
type CheckResult = Base<"check"> & {
  source: string;
  check: BattleCheck | AssemblyCheck;
  code?: "CHECK_FAILED";
};
type Failure = Base<Exclude<Action, "refs">> & ArtJobFailure & { ok: false; missingPages?: number[] };
export type BattleArtResult = References | PageResult | AssemblyResult | CheckResult | Failure;

type TemplateRevision = { template: string; build: string; packIndex: string };
type PageRecipe = TemplateRevision & { page: number; palette: string[]; chromaKey: string };
type BattleReceipt = PageRecipe & GenerationReceipt & { type: "battle" };
type PageMetadata = PageRecipe & { version: 1; kind: "battle-page"; sha256: string };
type AssemblyMetadata = TemplateRevision & { version: 1; kind: "battle-assembly"; clips?: string[]; sources: string[] };
type BattleMetadata = PageMetadata | AssemblyMetadata;

const JOB_PREFIX = "battle-art-";
const PAGE = "page.png";
const RESULT = "result.json";
const ATLAS = "battle-atlas.png";
const MANIFEST = "battle-animations.json";
const LOADER = "battle-loader.gd";
const PLAYBACK = "preview.apng";

function json(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value, null, 2) + "\n");
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function failure(action: Failure["action"], code: string, extra: Partial<Failure> = {}): Failure {
  return { ...extra, action, type: "battle", ok: false, code };
}

function businessReason(error: unknown): string | undefined {
  if (error instanceof Error) {
    if (error.message.startsWith("PAGE_CHECK_FAILED: ")) return error.message.slice("PAGE_CHECK_FAILED: ".length);
    if (/^(The raw |Battle |Select one or more )/.test(error.message)) return error.message;
  }
  return meshFailureReason(error);
}

function templateOf(catalog: BattleCatalog, id?: string): BattleTemplate {
  if (!id) throw new Error("TEMPLATE_REQUIRED");
  if (!Object.hasOwn(catalog.templates, id)) throw new Error("INVALID_BATTLE_TEMPLATE");
  return catalog.templates[id];
}

async function pageOf(catalog: BattleCatalog, template: string | undefined, page: number | undefined) {
  const selected = templateOf(catalog, template);
  if (page === undefined) throw new Error("PAGE_REQUIRED");
  if (!Number.isSafeInteger(page) || page < 0 || page >= selected.pages.length) throw new Error("INVALID_BATTLE_PAGE");
  return loadBattlePage(ART_REPOSITORY, template!, page);
}

function revision(catalog: BattleCatalog, template: string): TemplateRevision {
  return { template, build: catalog.steam_build, packIndex: catalog.pack_index };
}

function checkRevision(catalog: BattleCatalog, value: TemplateRevision) {
  if (value.build !== catalog.steam_build || value.packIndex !== catalog.pack_index) throw new Error("TEMPLATE_VERSION_MISMATCH");
}

async function references(ctx: ArtToolContext, params: BattleArtParams, catalog: BattleCatalog): Promise<References> {
  let palette: readonly string[] | undefined;
  if (typeof params.palette === "string") {
    const workspace = realpathSync(ctx.cwd);
    palette = getPalette(workspace, findBoundMod(ctx, workspace, params), params.palette);
  } else {
    palette = params.palette;
  }
  const suggestedChromaKey = palette ? validateBattleColors(palette, params.chromaKey).chromaKey : selectStaticChromaKey();
  const base = {
    action: "refs", type: "battle", ok: true, build: catalog.steam_build, defaultByMotion: catalog.default_by_motion, suggestedChromaKey,
  } as const;
  if (params.template === undefined) {
    if (params.page !== undefined || params.clips !== undefined) throw new Error("TEMPLATE_REQUIRED");
    const templates = Object.entries(catalog.templates).map(([id, t]) => ({
      id, name: t.name_zh, motion: t.selection_tags_zh, frameSize: t.frame_size, pageCount: t.pages.length,
      releaseRegisterFrame: t.release_register_frame, clips: Object.keys(t.clips),
    }));
    return { ...base, templates };
  }
  const template = templateOf(catalog, params.template);
  const selected = params.page === undefined ? undefined : await pageOf(catalog, params.template, params.page);
  const clips = params.clips ? [...params.clips] : Object.keys(template.clips);
  const requiredPages = requiredBattlePages(catalog, params.template, clips);
  const clipDetails = Object.fromEntries(clips.map(name => [name, template.clips[name]]));
  return {
    ...base, template: params.template, page: selected?.pageIndex, reference: selected?.path, slots: selected?.slots,
    references: template.pages.map(battlePagePath), frameSize: template.frame_size, groundOrigin: template.ground_origin, motion: template.selection_tags_zh,
    releaseRegisterFrame: template.release_register_frame, clips, requiredPages, clipDetails,
  };
}

function getRecipe(workspace: string, mod: string, params: BattleArtParams, page: BattlePage, saved?: PageRecipe): PageRecipe {
  const colors = getPalette(workspace, mod, params.palette) ?? saved?.palette;
  if (!colors) throw new Error("PALETTE_REQUIRED");
  const { palette, chromaKey } = validateBattleColors(colors, params.chromaKey ?? saved?.chromaKey);
  return { ...revision(page.catalog, page.templateId), page: page.pageIndex, palette, chromaKey };
}

function readBattleReceipt(workspace: string, job: string): BattleReceipt | undefined {
  const stored = readGenerationReceipt(workspace, job) as BattleReceipt | undefined;
  if (!stored) return undefined;
  if (stored.type !== "battle" || typeof stored.template !== "string" || !Number.isSafeInteger(stored.page) ||
    stored.aspectRatio !== "3:2" || stored.background !== "opaque" || !Array.isArray(stored.palette) ||
    typeof stored.chromaKey !== "string") throw new Error("INVALID_TASK_RECEIPT");
  validateBattleColors(stored.palette, stored.chromaKey);
  return stored;
}

async function prepareGeneration(workspace: string, mod: string, params: BattleArtParams, catalog: BattleCatalog): Promise<PreparedArtJob<BattleReceipt>> {
  if (!params.prompt?.trim() || Buffer.byteLength(params.prompt) > MAX_METADATA_BYTES / 2) throw new Error("INVALID_PROMPT");
  const page = await pageOf(catalog, params.template, params.page);
  const recipe = getRecipe(workspace, mod, params, page);
  const identity = params.playerRef === undefined ? undefined
    : prepareImage(readRequired(workspace, modFile(workspace, mod, params.playerRef, ".png"), MAX_REFERENCE_BYTES));
  const files = [
    { name: "template.png", bytes: page.png },
    { name: "palette.txt", bytes: Buffer.from(recipe.palette.join("\n") + "\n") },
  ];
  if (identity) files.push({ name: "identity.png", bytes: identity });
  const prompt = params.prompt;
  return {
    files, uploads: (identity ? [page.png, identity] : [page.png]).map(imageUri),
    receipt: (region) => ({ ...recipe, type: "battle", version: 1, region, prompt, aspectRatio: "3:2", background: "opaque" }),
  };
}

async function finishPage(
  workspace: string, job: string, action: PageResult["action"], page: BattlePage, recipe: PageRecipe,
  input: Buffer, source: string, taskId?: string, signal?: AbortSignal,
): Promise<PageResult | Failure> {
  signal?.throwIfAborted();
  const { width, height } = readPngSize(input);
  const sourceSize: ArtSize = [width, height];
  const { palette, chromaKey } = recipe;
  const { png, check, mapping } = await processBattlePage({ page, source: input, palette, chromaKey, signal });
  const previewBytes = enlargePng(png, 4);
  signal?.throwIfAborted();
  if (action === "process" && !reserveJob(workspace, job)) return failure(action, "OUTPUT_EXISTS");
  const pageRecord: PageMetadata = {
    ...revision(page.catalog, page.templateId), page: page.pageIndex, palette: recipe.palette, chromaKey: recipe.chromaKey,
    version: 1, kind: "battle-page", sha256: sha256(png),
  };
  const names = [PAGE, "preview.png", RESULT];
  publish(workspace, join(job, PAGE), png);
  publish(workspace, join(job, "preview.png"), previewBytes);
  publish(workspace, join(job, RESULT), json({ ...pageRecord, source, sourceSize, taskId, mapping, check }));
  if (action === "generate") {
    names.push("raw.png", "task.json", "task-id.txt", "template.png", "palette.txt");
    if (checkedPath(workspace, join(job, "identity.png"), "file")) names.push("identity.png");
  }
  const artifacts = names.map(name => portablePath(workspace, join(job, name)));
  const [path, preview, metadata] = artifacts;
  return {
    action, type: "battle", template: page.templateId, page: page.pageIndex, ok: check.ok,
    code: check.ok ? undefined : "CHECK_FAILED", path, preview, metadata, source, sourceSize,
    raw: action === "generate" ? source : undefined, taskId, check, mapping, artifacts,
  };
}

function generate(
  pi: ArtSettingsSource, ctx: ArtToolContext, workspace: string, mod: string, job: string,
  params: BattleArtParams, catalog: BattleCatalog, signal: AbortSignal | undefined, dialog: ConsentDialog,
) {
  const { taskId } = params;
  if (taskId !== undefined && !validMeshyTaskId(taskId)) throw new Error("INVALID_TASK_ID");
  if (params.source !== undefined) throw new Error("INVALID_GENERATE_SOURCE");
  if (taskId && [params.prompt, params.palette, params.chromaKey, params.playerRef].some(value => value !== undefined)) {
    throw new Error("INVALID_RESUME_OPTIONS");
  }
  return runPaidArtJob({
    pi, ctx, workspace, job, taskId, signal, dialog,
    prepare: () => prepareGeneration(workspace, mod, params, catalog),
    restore: () => {
      const recipe = readBattleReceipt(workspace, job);
      if (recipe) {
        checkRevision(catalog, recipe);
        if ((params.template !== undefined && params.template !== recipe.template) ||
          (params.page !== undefined && params.page !== recipe.page)) throw new Error("TASK_MISMATCH");
      }
      return recipe;
    },
    finish: async (recipe, input, raw, savedTaskId) => {
      const page = await pageOf(catalog, recipe.template, recipe.page);
      return finishPage(workspace, job, "generate", page, recipe, input, raw, savedTaskId, signal);
    },
    failed: (error) => failure("generate", error.code, { ...error, template: params.template, page: params.page }),
    failureReason: businessReason,
  });
}

async function processLocal(
  workspace: string, mod: string, job: string, params: BattleArtParams, catalog: BattleCatalog, signal?: AbortSignal,
) {
  if (!params.source) throw new Error("SOURCE_REQUIRED");
  const sourcePath = modFile(workspace, mod, params.source, ".png");
  const input = readRequired(workspace, sourcePath);
  const originalJob = dirname(sourcePath);
  const saved = basename(sourcePath) === "raw.png" && isBattleJob(mod, originalJob) ? readBattleReceipt(workspace, originalJob) : undefined;
  if (saved) {
    checkRevision(catalog, saved);
    if ((params.template !== undefined && params.template !== saved.template) ||
      (params.page !== undefined && params.page !== saved.page)) throw new Error("TASK_MISMATCH");
  }
  const page = await pageOf(catalog, params.template ?? saved?.template, params.page ?? saved?.page);
  const recipe = getRecipe(workspace, mod, params, page, saved);
  if (checkedPath(workspace, job, "directory")) return failure("process", "OUTPUT_EXISTS");
  try {
    return await finishPage(workspace, job, "process", page, recipe, input, portablePath(workspace, sourcePath), undefined, signal);
  } catch (error) {
    return failure("process", failureCode(error, "PROCESS_FAILED", signal), {
      template: page.templateId, page: page.pageIndex, reason: businessReason(error),
    });
  }
}

function isBattleJob(mod: string, job: string) {
  return dirname(job) === join(mod, ".preview") && basename(job).startsWith(JOB_PREFIX);
}

function readMetadata(workspace: string, mod: string, source: string, names: readonly string[]): BattleMetadata {
  const job = dirname(source);
  if (!isBattleJob(mod, job) || !names.includes(basename(source))) invalidPath();
  const bytes = readChecked(workspace, join(job, RESULT), MAX_METADATA_BYTES);
  if (!bytes) throw new Error("MISSING_RESULT_METADATA");
  let record: BattleMetadata | null;
  try {
    record = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("INVALID_RESULT_METADATA");
  }
  if (!record || record.version !== 1 || typeof record.template !== "string" ||
    typeof record.build !== "string" || typeof record.packIndex !== "string") throw new Error("INVALID_RESULT_METADATA");
  if (record.kind === "battle-page" && Number.isSafeInteger(record.page) && Array.isArray(record.palette) &&
    typeof record.chromaKey === "string" && /^[0-9a-f]{64}$/.test(record.sha256)) return record;
  if (record.kind === "battle-assembly" && Array.isArray(record.sources) && record.sources.every(path => typeof path === "string") &&
    (record.clips === undefined || (Array.isArray(record.clips) && record.clips.every(name => typeof name === "string")))) return record;
  throw new Error("INVALID_RESULT_METADATA");
}

async function readProcessedPage(workspace: string, catalog: BattleCatalog, asset: string, record: PageMetadata) {
  checkRevision(catalog, record);
  const page = await pageOf(catalog, record.template, record.page);
  const png = readRequired(workspace, asset);
  const check = checkBattlePage({ ...record, page, png });
  if (sha256(png) !== record.sha256) {
    return { png, check: { ...check, ok: false, errors: [...check.errors, "Processed PNG differs from its saved result."] } };
  }
  return { png, check };
}

async function collectPages(
  workspace: string, mod: string, catalog: BattleCatalog, record: AssemblyMetadata, signal?: AbortSignal,
) {
  const pages = new Map<number, Buffer>();
  const required = requiredBattlePages(catalog, record.template, record.clips);
  let expectedPalette: string | undefined;
  for (const input of record.sources) {
    signal?.throwIfAborted();
    const source = modFile(workspace, mod, input, ".png");
    const metadata = readMetadata(workspace, mod, source, [PAGE]);
    if (metadata.kind !== "battle-page") throw new Error("INVALID_PAGE_METADATA");
    if (metadata.template !== record.template) throw new Error("PAGE_TEMPLATE_MISMATCH");
    if (pages.has(metadata.page)) throw new Error("DUPLICATE_PAGE");
    const { png, check } = await readProcessedPage(workspace, catalog, source, metadata);
    if (!check.ok) throw new Error(`PAGE_CHECK_FAILED: Battle page ${metadata.page}: ${check.errors.join(" ")}`);
    const palette = validateBattleColors(metadata.palette, metadata.chromaKey).palette.sort().join(",");
    if (expectedPalette !== undefined && palette !== expectedPalette) throw new Error("PAGE_PALETTE_MISMATCH");
    expectedPalette = palette;
    pages.set(metadata.page, png);
  }
  return { pages, missing: required.filter(page => !pages.has(page)) };
}

function buildAssembly(catalog: BattleCatalog, record: AssemblyMetadata, pages: ReadonlyMap<number, Buffer>) {
  const output = exportBattle({
    catalog, templateId: record.template, pages, clips: record.clips, atlasFilename: ATLAS, manifestFilename: MANIFEST,
  });
  const files = [
    [ATLAS, output.atlas], [PLAYBACK, output.preview], [MANIFEST, json(output.manifest)], [LOADER, Buffer.from(output.loader)],
  ] as const;
  const check = { ok: true, errors: [], pages: output.manifest.pages, clips: Object.keys(output.manifest.clips) };
  return { files, check };
}

async function assemble(
  workspace: string, mod: string, job: string, params: BattleArtParams, catalog: BattleCatalog, signal?: AbortSignal,
): Promise<AssemblyResult | Failure> {
  const template = params.template;
  templateOf(catalog, template);
  if (!params.sources) throw new Error("SOURCES_REQUIRED");
  if (checkedPath(workspace, job, "directory")) return failure("assemble", "OUTPUT_EXISTS");
  const sources = params.sources.map(source => portablePath(workspace, modFile(workspace, mod, source, ".png")));
  const record: AssemblyMetadata = {
    ...revision(catalog, template!), version: 1, kind: "battle-assembly", clips: params.clips && [...params.clips], sources,
  };
  try {
    const { pages, missing } = await collectPages(workspace, mod, catalog, record, signal);
    if (missing.length) return failure("assemble", "MISSING_PAGES", { template, missingPages: missing });
    const { files, check } = buildAssembly(catalog, record, pages);
    signal?.throwIfAborted();
    if (!reserveJob(workspace, job)) return failure("assemble", "OUTPUT_EXISTS");
    for (const [filename, bytes] of files) publish(workspace, join(job, filename), bytes);
    publish(workspace, join(job, RESULT), json(record));
    const [path, preview, manifest, loader] = files.map(([filename]) => portablePath(workspace, join(job, filename)));
    const metadata = portablePath(workspace, join(job, RESULT));
    const artifacts = [path, preview, manifest, loader, metadata];
    return { action: "assemble", type: "battle", ok: true, template: record.template, path, preview, metadata, manifest, loader, sources, check, artifacts };
  } catch (error) {
    const code = failureCode(error, "ASSEMBLE_FAILED", signal);
    if (code === "INVALID_PATH") throw error;
    return failure("assemble", code, { template, reason: businessReason(error) });
  }
}

async function checkOutput(
  workspace: string, mod: string, params: BattleArtParams, catalog: BattleCatalog, signal?: AbortSignal,
): Promise<CheckResult | Failure> {
  if (!params.source) throw new Error("SOURCE_REQUIRED");
  const sourcePath = modFile(workspace, mod, params.source);
  const source = portablePath(workspace, sourcePath);
  try {
    signal?.throwIfAborted();
    const metadata = readMetadata(workspace, mod, sourcePath, [RESULT, PAGE, ATLAS, MANIFEST]);
    const template = metadata.template;
    const page = metadata.kind === "battle-page" ? metadata.page : undefined;
    if ((params.template !== undefined && params.template !== template) || (params.page !== undefined && params.page !== page)) {
      throw new Error("RESULT_MISMATCH");
    }
    const job = dirname(sourcePath);
    let check: BattleCheck | AssemblyCheck;
    if (metadata.kind === "battle-page") {
      if (![RESULT, PAGE].includes(basename(sourcePath))) throw new Error("RESULT_MISMATCH");
      ({ check } = await readProcessedPage(workspace, catalog, join(job, PAGE), metadata));
    } else {
      if (![RESULT, ATLAS, MANIFEST].includes(basename(sourcePath))) throw new Error("RESULT_MISMATCH");
      checkRevision(catalog, metadata);
      const { pages, missing } = await collectPages(workspace, mod, catalog, metadata, signal);
      if (missing.length) return failure("check", "MISSING_PAGES", { template, missingPages: missing });
      const assembled = buildAssembly(catalog, metadata, pages);
      const errors = assembled.files
        .filter(([name, expected]) => !readChecked(workspace, join(job, name))?.equals(expected))
        .map(([name]) => `Missing or changed assembly file: ${name}.`);
      check = { ...assembled.check, ok: !errors.length, errors };
    }
    signal?.throwIfAborted();
    return { action: "check", type: "battle", source, template, page, check, ok: check.ok, code: check.ok ? undefined : "CHECK_FAILED" };
  } catch (error) {
    const code = failureCode(error, "CHECK_FAILED", signal);
    if (code === "INVALID_PATH") throw error;
    return failure("check", code, { reason: businessReason(error) });
  }
}

export async function runBattleArtTool(
  pi: ArtSettingsSource, ctx: ArtToolContext, params: BattleArtParams, signal: AbortSignal | undefined, dialog: ConsentDialog,
): Promise<BattleArtResult> {
  if (params.type !== "battle") throw new Error("INVALID_TYPE");
  if ((params.action !== "assemble" && params.sources !== undefined) ||
    (params.action !== "assemble" && params.action !== "refs" && params.clips !== undefined) ||
    (params.action !== "generate" && [params.taskId, params.prompt, params.playerRef].some(value => value !== undefined)) ||
    (params.action === "assemble" && [params.source, params.page, params.palette, params.chromaKey].some(value => value !== undefined)) ||
    (params.action === "check" && [params.palette, params.chromaKey].some(value => value !== undefined))) {
    throw new Error("INVALID_BATTLE_OPTIONS");
  }
  const catalog = await loadBattleCatalog(ART_REPOSITORY);
  if (params.action === "refs") return references(ctx, params, catalog);
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  if (params.action === "check") return checkOutput(workspace, mod, params, catalog, signal);
  const job = jobPath(workspace, mod, JOB_PREFIX, params.name);
  if (params.action === "assemble") return assemble(workspace, mod, job, params, catalog, signal);
  if (params.action === "process") return processLocal(workspace, mod, job, params, catalog, signal);
  if (params.action === "generate") return generate(pi, ctx, workspace, mod, job, params, catalog, signal, dialog);
  throw new Error("INVALID_ACTION");
}
