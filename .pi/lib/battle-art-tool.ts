import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  ART_REPOSITORY, checkedPath, findBoundMod, getPalette, invalidPath, jobPath,
  MAX_METADATA_BYTES, modFile, portablePath, PLAYER_REFERENCE_FILES, readPlayerReference, publish, readChecked,
  readRequired, reserveJob, type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import { readPngSize } from "./art-png.ts";
import {
  battlePagePath, battleTemplateFormat, checkBattlePage, loadBattleCatalog, loadBattlePage, markBattleReleaseFrame,
  processBattlePage, validateBattleColors, validateBattleReleaseFrame,
  type BattleCatalog, type BattleClip, type BattlePage, type BattleSlot, type BattleTemplate,
} from "./battle-art.ts";
import { exportBattle, requiredBattlePages } from "./battle-export.ts";
import { BATTLE_DESIGN_CARD, readBattleDesignCardInputs, readBattleOriginalPreviews, readBattleOriginalSheet, renderBattleDesignCard } from "./battle-design-card.ts";
import { validMeshyTaskId } from "./meshy-image.ts";
import {
  failureCode, meshFailureReason, readGenerationReceipt, runPaidArtJob,
  type ArtJobFailure, type ConsentDialog, type GenerationReceipt, type PreparedArtJob,
} from "./paid-art-job.ts";
import { createPaletteSwatch, enlargePng, selectStaticChromaKey, type ArtSize } from "./static-art.ts";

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
  releaseRegisterFrame?: number;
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
  role?: string;
  attackStyle?: string;
  actionFrames?: Record<string, number>;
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
  role?: string;
  attackStyle?: string;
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
  releaseRegisterFrame?: number;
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
  designCard?: string;
  releaseRegisterFrame?: number;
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
type PageRecipe = TemplateRevision & { page: number; palette: string[]; chromaKey: string; releaseRegisterFrame?: number };
type BattleReceipt = PageRecipe & GenerationReceipt & { type: "battle" };
type PageMetadata = PageRecipe & { version: 1; kind: "battle-page"; sha256: string; source?: string };
type AssemblyMetadata = TemplateRevision & { version: 1; kind: "battle-assembly"; clips?: string[]; sources: string[]; releaseRegisterFrame?: number };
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
  return loadBattlePage(ART_REPOSITORY, template!, page, catalog);
}

function revision(catalog: BattleCatalog, template: string): TemplateRevision {
  return { template, build: catalog.steam_build, packIndex: catalog.pack_index };
}

function checkRevision(catalog: BattleCatalog, value: TemplateRevision) {
  if (value.build !== catalog.steam_build || value.packIndex !== catalog.pack_index) throw new Error("TEMPLATE_VERSION_MISMATCH");
}

type BattleCatalogs = { legacy: BattleCatalog; "4x4": BattleCatalog };
function catalogFor(catalogs: BattleCatalogs, template?: string): BattleCatalog {
  return catalogs[battleTemplateFormat(template)];
}

async function references(ctx: ArtToolContext, params: BattleArtParams, catalogs: BattleCatalogs): Promise<References> {
  const catalog = params.template === undefined ? catalogs["4x4"] : catalogFor(catalogs, params.template);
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
    const templates = [catalog, catalogs.legacy].flatMap(source => Object.entries(source.templates).map(([id, t]) => ({
      id, name: t.name_zh, motion: t.motion ? [t.motion] : t.selection_tags_zh,
      frameSize: t.frame_size, pageCount: t.pages.length, role: t.role, attackStyle: t.attackStyle,
      releaseRegisterFrame: t.release_register_frame, clips: Object.keys(t.clips),
      actionFrames: Object.fromEntries(Object.entries(t.clips).map(([name, clip]) => [name, clip.frames.length])),
    })));
    return { ...base, templates };
  }
  const template = templateOf(catalog, params.template);
  const selected = params.page === undefined ? undefined : await pageOf(catalog, params.template, params.page);
  const clips = params.clips ? [...params.clips] : Object.keys(template.clips);
  const requiredPages = requiredBattlePages(catalog, params.template, clips);
  const clipDetails = Object.fromEntries(clips.map(name => [name, template.clips[name]]));
  return {
    ...base, template: params.template, page: selected?.pageIndex, reference: selected?.path, slots: selected?.slots,
    references: template.pages.map(battlePagePath), frameSize: template.frame_size, groundOrigin: template.ground_origin, motion: template.motion ? [template.motion] : template.selection_tags_zh,
    role: template.role, attackStyle: template.attackStyle, releaseRegisterFrame: template.release_register_frame, clips, requiredPages, clipDetails,
  };
}

function getRecipe(workspace: string, mod: string, params: BattleArtParams, page: BattlePage, saved?: PageRecipe): PageRecipe {
  const colors = getPalette(workspace, mod, params.palette) ?? saved?.palette;
  if (!colors) throw new Error("PALETTE_REQUIRED");
  const { palette, chromaKey } = validateBattleColors(colors, params.chromaKey ?? saved?.chromaKey);
  const modern = battleTemplateFormat(page.templateId) === "4x4";
  if (params.releaseRegisterFrame !== undefined && (!modern || page.pageIndex !== 0)) throw new Error("INVALID_BATTLE_OPTIONS");
  const releaseRegisterFrame = modern && page.pageIndex === 0
    ? validateBattleReleaseFrame(page.template, params.releaseRegisterFrame ?? saved?.releaseRegisterFrame ?? page.template.release_register_frame)
    : undefined;
  return { ...revision(page.catalog, page.templateId), page: page.pageIndex, palette, chromaKey, releaseRegisterFrame };
}

function readBattleReceipt(workspace: string, job: string, allowArk = false): BattleReceipt | undefined {
  const stored = readGenerationReceipt(workspace, job, allowArk) as BattleReceipt | undefined;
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
  const identity = readPlayerReference(workspace, mod, params.playerRef);
  const modern = battleTemplateFormat(page.templateId) === "4x4";
  if (modern && !identity) throw new Error("BATTLE_CONCEPT_REQUIRED: Pass the approved champion concept in playerRef.");
  const marked = recipe.releaseRegisterFrame === undefined ? page.png : markBattleReleaseFrame(page, recipe.releaseRegisterFrame);
  const references = [{ name: "template.png", bytes: marked }];
  if (modern) references.push({ name: "palette.png", bytes: createPaletteSwatch(recipe.palette) });
  if (identity) references.push(identity);
  const localFiles = [{ name: "palette.txt", bytes: Buffer.from(recipe.palette.join("\n") + "\n") }];
  const prompt = params.prompt;
  return {
    localFiles, references, canvas: page.catalog.layout.sheet,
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
  const modern = battleTemplateFormat(page.templateId) === "4x4";
  const previewBytes = enlargePng(png, modern ? 8 : 4);
  signal?.throwIfAborted();
  if (action === "process" && !reserveJob(workspace, job)) return failure(action, "OUTPUT_EXISTS");
  const pageRecord: PageMetadata = {
    ...revision(page.catalog, page.templateId), page: page.pageIndex, palette: recipe.palette, chromaKey: recipe.chromaKey, releaseRegisterFrame: recipe.releaseRegisterFrame,
    version: 1, kind: "battle-page", sha256: sha256(png),
  };
  const names = [PAGE, "preview.png", RESULT];
  publish(workspace, join(job, PAGE), png);
  publish(workspace, join(job, "preview.png"), previewBytes);
  publish(workspace, join(job, RESULT), json({ ...pageRecord, source, sourceSize, taskId, mapping, check }));
  if (action === "generate") {
    names.push("raw.png", "template.png", "palette.txt");
    names.push(...["request.json", "task.json", "task-id.txt"].filter(name => checkedPath(workspace, join(job, name), "file")));
    if (modern) names.push("palette.png");
    names.push(...PLAYER_REFERENCE_FILES.filter(name => checkedPath(workspace, join(job, name), "file")));
  }
  const artifacts = names.map(name => portablePath(workspace, join(job, name)));
  const [path, preview, metadata] = artifacts;
  return {
    action, type: "battle", template: page.templateId, page: page.pageIndex, ok: check.ok,
    code: check.ok ? undefined : "CHECK_FAILED", path, preview, metadata, source, sourceSize,
    raw: action === "generate" ? source : undefined, taskId, check, mapping, artifacts, releaseRegisterFrame: recipe.releaseRegisterFrame,
  };
}

function generate(
  pi: ArtSettingsSource, ctx: ArtToolContext, workspace: string, mod: string, job: string,
  params: BattleArtParams, catalogs: BattleCatalogs, signal: AbortSignal | undefined, dialog: ConsentDialog,
) {
  const { taskId } = params;
  if (taskId !== undefined && !validMeshyTaskId(taskId)) throw new Error("INVALID_TASK_ID");
  if (params.source !== undefined) throw new Error("INVALID_GENERATE_SOURCE");
  if (taskId && [params.prompt, params.palette, params.chromaKey, params.playerRef, params.releaseRegisterFrame].some(value => value !== undefined)) {
    throw new Error("INVALID_RESUME_OPTIONS");
  }
  return runPaidArtJob({
    pi, ctx, workspace, job, taskId, signal, dialog,
    prepare: () => prepareGeneration(workspace, mod, params, catalogFor(catalogs, params.template)),
    restore: () => {
      const recipe = readBattleReceipt(workspace, job);
      if (recipe) {
        checkRevision(catalogFor(catalogs, recipe.template), recipe);
        if ((params.template !== undefined && params.template !== recipe.template) ||
          (params.page !== undefined && params.page !== recipe.page)) throw new Error("TASK_MISMATCH");
      }
      return recipe;
    },
    finish: async (recipe, input, raw, savedTaskId) => {
      const page = await pageOf(catalogFor(catalogs, recipe.template), recipe.template, recipe.page);
      return finishPage(workspace, job, "generate", page, recipe, input, raw, savedTaskId, signal);
    },
    failed: (error) => failure("generate", error.code, { ...error, template: params.template, page: params.page }),
    failureReason: businessReason,
  });
}

async function processLocal(
  workspace: string, mod: string, job: string, params: BattleArtParams, catalogs: BattleCatalogs, signal?: AbortSignal,
) {
  if (!params.source) throw new Error("SOURCE_REQUIRED");
  const sourcePath = modFile(workspace, mod, params.source, ".png");
  const input = readRequired(workspace, sourcePath);
  const originalJob = dirname(sourcePath);
  const saved = basename(sourcePath) === "raw.png" && isBattleJob(mod, originalJob) ? readBattleReceipt(workspace, originalJob, true) : undefined;
  const catalog = catalogFor(catalogs, params.template ?? saved?.template);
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
  let palette: string[] | undefined;
  let releaseRegisterFrame: number | undefined;
  const pageSources = [];
  for (const input of record.sources) {
    signal?.throwIfAborted();
    const source = modFile(workspace, mod, input, ".png");
    const metadata = readMetadata(workspace, mod, source, [PAGE]);
    if (metadata.kind !== "battle-page") throw new Error("INVALID_PAGE_METADATA");
    if (metadata.template !== record.template) throw new Error("PAGE_TEMPLATE_MISMATCH");
    if (pages.has(metadata.page)) throw new Error("DUPLICATE_PAGE");
    const { png, check } = await readProcessedPage(workspace, catalog, source, metadata);
    if (!check.ok) throw new Error(`PAGE_CHECK_FAILED: Battle page ${metadata.page}: ${check.errors.join(" ")}`);
    const colors = validateBattleColors(metadata.palette, metadata.chromaKey).palette.sort();
    if (palette && colors.join(",") !== palette.join(",")) throw new Error("PAGE_PALETTE_MISMATCH");
    palette = colors;
    if (metadata.page === 0) releaseRegisterFrame = metadata.releaseRegisterFrame;
    pages.set(metadata.page, png);
    pageSources.push({ page: metadata.page, source, originalSource: metadata.source });
  }
  return { pages, palette: palette ?? [], releaseRegisterFrame, pageSources, missing: required.filter(page => !pages.has(page)) };
}

function buildAssembly(catalog: BattleCatalog, record: AssemblyMetadata, pages: ReadonlyMap<number, Buffer>, card = false) {
  const output = exportBattle({
    catalog, templateId: record.template, pages, clips: record.clips, atlasFilename: ATLAS, manifestFilename: MANIFEST,
    releaseRegisterFrame: record.releaseRegisterFrame, applyReleaseRegisterFrame: battleTemplateFormat(record.template) === "4x4",
    includeClipPreviews: card,
  });
  const previewName = battleTemplateFormat(record.template) === "4x4" ? "preview.png" : PLAYBACK;
  const files = [
    [ATLAS, output.atlas], [previewName, output.preview], [MANIFEST, json(output.manifest)], [LOADER, Buffer.from(output.loader)],
  ] as const;
  const check = { ok: true, errors: [], pages: output.manifest.pages, clips: Object.keys(output.manifest.clips) };
  return { files, check, output };
}

async function assemble(
  workspace: string, mod: string, job: string, params: BattleArtParams, catalog: BattleCatalog, lang: "zh" | "en", signal?: AbortSignal,
): Promise<AssemblyResult | Failure> {
  const template = params.template;
  const selected = templateOf(catalog, template);
  const modern = battleTemplateFormat(template) === "4x4";
  if (!modern && params.releaseRegisterFrame !== undefined) throw new Error("INVALID_BATTLE_OPTIONS");
  if (!params.sources) throw new Error("SOURCES_REQUIRED");
  if (checkedPath(workspace, job, "directory")) return failure("assemble", "OUTPUT_EXISTS");
  const sources = params.sources.map(source => portablePath(workspace, modFile(workspace, mod, source, ".png")));
  const record: AssemblyMetadata = {
    ...revision(catalog, template!), version: 1, kind: "battle-assembly", clips: params.clips && [...params.clips], sources,
  };
  try {
    const { pages, missing, palette, releaseRegisterFrame, pageSources } = await collectPages(workspace, mod, catalog, record, signal);
    if (missing.length) return failure("assemble", "MISSING_PAGES", { template, missingPages: missing });
    if (modern) {
      record.releaseRegisterFrame = validateBattleReleaseFrame(selected,
        params.releaseRegisterFrame ?? releaseRegisterFrame ?? selected.release_register_frame);
    }
    const { files, check, output } = buildAssembly(catalog, record, pages, modern);
    let card: Buffer | undefined;
    if (modern && output.clipPreviews) {
      let identity: Buffer | undefined;
      const comparisons = [];
      for (const entry of pageSources.sort((a, b) => a.page - b.page)) {
        signal?.throwIfAborted();
        const page = await pageOf(catalog, template, entry.page);
        const inputs = readBattleDesignCardInputs(workspace, mod, entry.source, entry.originalSource);
        identity ??= inputs.identity;
        comparisons.push({
          page: entry.page, processed: pages.get(entry.page)!,
          reference: markBattleReleaseFrame(page, output.manifest.release_register_frame), raw: inputs.raw,
        });
      }
      card = renderBattleDesignCard({
        name: params.name!, lang, originalName: lang === "zh" ? selected.name_zh : template!.replace(/_4x4$/, ""),
        manifest: output.manifest, palette, identity, pages: comparisons, clipPreviews: output.clipPreviews,
        template: selected, atlas: output.atlas, originalSheet: readBattleOriginalSheet(ART_REPOSITORY, template!),
        originalPreviews: readBattleOriginalPreviews(ART_REPOSITORY, template!, Object.keys(output.manifest.clips)),
      });
    }
    signal?.throwIfAborted();
    if (!reserveJob(workspace, job)) return failure("assemble", "OUTPUT_EXISTS");
    for (const [filename, bytes] of files) publish(workspace, join(job, filename), bytes);
    if (card) publish(workspace, join(job, BATTLE_DESIGN_CARD), card);
    publish(workspace, join(job, RESULT), json(record));
    const [path, preview, manifest, loader] = files.map(([filename]) => portablePath(workspace, join(job, filename)));
    const metadata = portablePath(workspace, join(job, RESULT));
    const designCard = card && portablePath(workspace, join(job, BATTLE_DESIGN_CARD));
    const artifacts = [path, preview, manifest, loader, metadata, ...(designCard ? [designCard] : [])];
    return {
      action: "assemble", type: "battle", ok: true, template: record.template, path, preview, metadata, manifest, loader,
      releaseRegisterFrame: output.manifest.release_register_frame, designCard, sources, check, artifacts,
    };
  } catch (error) {
    const code = failureCode(error, "ASSEMBLE_FAILED", signal);
    if (code === "INVALID_PATH") throw error;
    return failure("assemble", code, { template, reason: businessReason(error) });
  }
}

async function checkOutput(
  workspace: string, mod: string, params: BattleArtParams, catalogs: BattleCatalogs, signal?: AbortSignal,
): Promise<CheckResult | Failure> {
  if (!params.source) throw new Error("SOURCE_REQUIRED");
  const sourcePath = modFile(workspace, mod, params.source);
  const source = portablePath(workspace, sourcePath);
  try {
    signal?.throwIfAborted();
    const metadata = readMetadata(workspace, mod, sourcePath, [RESULT, PAGE, ATLAS, MANIFEST]);
    const template = metadata.template;
    const catalog = catalogFor(catalogs, template);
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
  if ((params.action === "refs" || params.action === "check") && params.releaseRegisterFrame !== undefined) {
    throw new Error("INVALID_BATTLE_OPTIONS");
  }
  const [legacy, modern] = await Promise.all([loadBattleCatalog(ART_REPOSITORY), loadBattleCatalog(ART_REPOSITORY, "4x4")]);
  const catalogs = { legacy, "4x4": modern };
  if (params.action === "refs") return references(ctx, params, catalogs);
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  if (params.action === "check") return checkOutput(workspace, mod, params, catalogs, signal);
  const job = jobPath(workspace, mod, JOB_PREFIX, params.name);
  if (params.action === "assemble") {
    const user = ctx.sessionManager.getEntries().findLast(entry => entry.type === "message" && entry.message.role === "user");
    const content = user?.type === "message" && "content" in user.message ? user.message.content : "";
    const lang = /\p{Script=Han}/u.test(JSON.stringify(content)) ? "zh" : "en";
    return assemble(workspace, mod, job, params, catalogFor(catalogs, params.template), lang, signal);
  }
  if (params.action === "process") return processLocal(workspace, mod, job, params, catalogs, signal);
  if (params.action === "generate") return generate(pi, ctx, workspace, mod, job, params, catalogs, signal, dialog);
  throw new Error("INVALID_ACTION");
}
