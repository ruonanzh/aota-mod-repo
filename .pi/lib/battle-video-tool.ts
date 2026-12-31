import { createHash } from "node:crypto";
import { realpathSync, rmdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { loadArkConfig } from "./ark-config-loader.ts";
import type { ArkConfig } from "./ark.ts";
import { decodePng, encodeApng, encodePng, readPngSize, type PngImage } from "./art-png.ts";
import {
  checkedPath, findBoundMod, getPalette, imageUri, jobPath, MAX_METADATA_BYTES, MAX_REFERENCE_BYTES, modFile,
  portablePath, publish, readChecked, readRequired, requireArtPrompt, reserveJob, type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import {
  decodeBattleVideo, encodeBattleVideoGif, findVideoDecoder, VIDEO_SOURCE_SECONDS,
  type VideoDecoder, type VideoSource,
} from "./battle-video-decode.ts";
import {
  BATTLE_CHROMA_KEY, BATTLE_FRAME_SIZE, BATTLE_GROUND_ORIGIN, BATTLE_SOURCE_SIZE, BATTLE_SPRITE_OFFSET,
  BATTLE_VIDEO_ATLAS_SIZE, BATTLE_VIDEO_PLAYBACK_FPS, VIDEO_CLIPS, VIDEO_FRAME_COUNT,
  hasBattleSourceSize, isBattleVideoReleaseIndex, measureBattleFrame, processBattleFrame, scaleBattleFrame,
} from "./champion-battle-geometry.ts";
import { failureCode, type ConsentDialog } from "./paid-art-job.ts";
import { clipColors, usedClipColors } from "./battle-clip-colors.ts";
import { blitNearest, cleanAlpha, cropPixels, newImage, validateChromaKey } from "./static-art.ts";
import { askAssetPermissionResult } from "./asset-confirmation.ts";
import { MAX_DOWNLOAD_BYTES, readDownloadBody } from "./download-body.ts";

export { VIDEO_CLIPS, VIDEO_FRAME_COUNT } from "./champion-battle-geometry.ts";
export type BattleVideoClip = typeof VIDEO_CLIPS[number];
export type BattleVideoParams = {
  action: "generate" | "check" | "process";
  clip: BattleVideoClip;
  modDir?: string;
  name?: string;
  firstFrame?: string;
  palette?: string | readonly string[];
  prompt?: string;
  source?: string;
  taskId?: string;
  releaseRegisterFrame?: number;
};

const paramsForVideo = {
  resolution: "480p", duration: VIDEO_SOURCE_SECONDS, ratio: "adaptive", generate_audio: false, watermark: false,
} as const;
const frameNames = Array.from({ length: VIDEO_FRAME_COUNT }, (_, i) => `frame-${String(i + 1).padStart(2, "0")}.png`);
const checks = { frameSize: BATTLE_FRAME_SIZE, groundOrigin: BATTLE_GROUND_ORIGIN, spriteOffset: BATTLE_SPRITE_OFFSET } as const;
const activeJobs = new Set<string>();
const firstFrameFile = "first-frame.png";
const rawFile = "source.mp4";
const processFile = "process.json";
const requestFile = "request.json";
const registerFile = "release-register.json";

type Workspace = { workspace: string; mod: string };
type Job = Workspace & { job: string; clip: BattleVideoClip };
type FrameRecipe = { firstFrame: string; palette: readonly string[] };
type VideoRequest = FrameRecipe & {
  kind: "ark-battle-video-request"; version: 1; clip: BattleVideoClip; endpoint: string;
  region: ArkConfig["region"]; billing: ArkConfig["billing"];
};
type LocalInputReceipt = FrameRecipe & { sourceSha256: string };
type LocalContext = { raw: string; sourceSha256: string };
type FrameCheck = ReturnType<typeof measureBattleFrame>;
export type BattleVideoProcessReceipt = FrameRecipe & LocalContext & typeof checks & {
  addedColors?: string[];
  kind: "battle-video"; version: 1; clip: BattleVideoClip; atlas: string; preview: string; gif: string; frames: string[];
  fps: number; playbackSeconds: number; sampledFrames: number[]; tailFrame: number; tailCheck: string;
  frameChecks: FrameCheck[]; tailValidation: FrameCheck; tailVsFirst: number; tailVsApproved: number;
  sampledEndVsFirst: number; uniqueOutputs: number; video: VideoSource;
};
type AtlasCheck = { size: readonly [number, number]; frames: FrameCheck[]; issues: string[] };
type Base = { type: "battle_video"; action: BattleVideoParams["action"]; clip: BattleVideoClip };
type Trace = { raw?: string; taskId?: string; request?: string };
export type BattleVideoResult = Base & Trace & (
  { ok: false; code: string; source?: string; check?: AtlasCheck } |
  { ok: true; source: string; check: AtlasCheck } |
  ({ ok: true; path: string; receipt: string; releaseRegisterFrame?: number; releaseRegister?: string } &
    BattleVideoProcessReceipt)
);

type Dependencies = {
  getConfig?: (pi: ArtSettingsSource) => Readonly<ArkConfig>;
  fetch?: typeof fetch;
  findDecoder?: typeof findVideoDecoder;
  pollMs?: number;
  pollTimeoutMs?: number;
};

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function taskPath(job: Job, name: string): string {
  return join(job.job, name);
}

function taskRelative(job: Job, name: string): string {
  return portablePath(job.workspace, taskPath(job, name));
}

function writeBytes(job: Job, name: string, bytes: Buffer): void {
  publish(job.workspace, taskPath(job, name), bytes);
}

function readBytes(job: Job, name: string, limit?: number): Buffer | undefined {
  return readChecked(job.workspace, taskPath(job, name), limit);
}

function writeJson(job: Job, name: string, value: object): void {
  const bytes = Buffer.from(JSON.stringify(value, null, 2) + "\n");
  if (bytes.length > MAX_METADATA_BYTES) throw new Error("METADATA_TOO_LARGE");
  publish(job.workspace, taskPath(job, name), bytes, name === registerFile ? "replace" : "once");
}

function readJson(job: Job, name: string): unknown {
  const bytes = readBytes(job, name, MAX_METADATA_BYTES);
  if (!bytes) return undefined;
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("INVALID_VIDEO_RECEIPT");
  }
}

function isMp4(bytes: Buffer): boolean {
  return bytes.length >= 20 && bytes.toString("ascii", 4, 8) === "ftyp";
}

function validTaskId(value: unknown): value is string {
  return typeof value === "string" && /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,160}$/.test(value);
}

function readTaskId(job: Job): string | undefined {
  const id = readBytes(job, "task-id.txt", 256)?.toString("utf8").trim();
  if (id !== undefined && !validTaskId(id)) throw new Error("INVALID_VIDEO_RECEIPT");
  return id;
}

function initialFrame(workspace: Workspace, path: string | undefined, paletteInput: BattleVideoParams["palette"]) {
  if (!path) throw new Error("BATTLE_VIDEO_FIRST_FRAME_REQUIRED");
  const { workspace: root, mod } = workspace;
  const input = modFile(root, mod, path, ".png");
  const bytes = readRequired(root, input, MAX_REFERENCE_BYTES);
  const palette = getPalette(root, mod, paletteInput);
  if (!palette) throw new Error("PALETTE_REQUIRED");
  validateChromaKey(BATTLE_CHROMA_KEY, palette);
  if (!hasBattleSourceSize(readPngSize(bytes))) throw new Error("INVALID_BATTLE_VIDEO_FIRST_FRAME");
  return { bytes, image: decodePng(bytes), recipe: { firstFrame: portablePath(root, input), palette } };
}

function restoreRecipe(job: Job, name: string, kind: string): FrameRecipe | undefined {
  const value = readJson(job, name);
  if (value === undefined) return undefined;
  const saved = value as Partial<VideoRequest> | null;
  if (!saved || saved.kind !== kind || saved.version !== 1 || saved.clip !== job.clip ||
    typeof saved.firstFrame !== "string" ||
    !Array.isArray(saved.palette) || !saved.palette.every(color => typeof color === "string")) {
    throw new Error("INVALID_VIDEO_RECEIPT");
  }
  modFile(job.workspace, job.mod, saved.firstFrame, ".png");
  return saved as FrameRecipe;
}

async function processApprovedFrame(image: PngImage, palette: readonly string[], signal?: AbortSignal) {
  const approved = await processBattleFrame(image, palette, signal);
  if (!measureBattleFrame(approved, palette).ok) throw new Error("INVALID_BATTLE_VIDEO_FIRST_FRAME");
  return { keyed: image, small: approved };
}

function restoreApprovedFrame(job: Job) {
  const bytes = readRequired(job.workspace, taskPath(job, firstFrameFile), MAX_REFERENCE_BYTES);
  if (!hasBattleSourceSize(readPngSize(bytes))) throw new Error("INVALID_VIDEO_RECEIPT");
  return decodePng(bytes);
}

function checkJobPalette(job: Job, recipe: FrameRecipe, params: BattleVideoParams): void {
  const palette = getPalette(job.workspace, job.mod, params.palette);
  if (palette && JSON.stringify(palette) !== JSON.stringify(recipe.palette)) throw new Error("OUTPUT_CONFLICT");
}

function checkAtlas(image: PngImage, palette: readonly string[]): AtlasCheck {
  const [w, h] = BATTLE_FRAME_SIZE;
  const size = [image.width, image.height] as const;
  if (size[0] !== BATTLE_VIDEO_ATLAS_SIZE[0] || size[1] !== BATTLE_VIDEO_ATLAS_SIZE[1]) return { size, frames: [], issues: ["size"] };
  const frames = frameNames.map((_, i) => measureBattleFrame(cropPixels(image, [i * w, 0, w, h]), palette));
  return { size, frames, issues: frames.some(frame => !frame.ok) ? ["frames"] : [] };
}

function registerIndex(value: number | undefined, clip: BattleVideoClip): void {
  if (value !== undefined && (clip !== "release_forward" || !isBattleVideoReleaseIndex(value))) {
    throw new Error("INVALID_RELEASE_REGISTER_FRAME");
  }
}

function selectedRegister(job: Job, selected: number | undefined) {
  const previous = readJson(job, registerFile) as {
    kind?: string; version?: number; clip?: string; releaseRegisterFrame?: number;
  } | null | undefined;
  if (previous !== undefined) {
    if (previous?.kind !== "battle-video-release-register" || previous.version !== 1 ||
      previous.clip !== job.clip || previous.releaseRegisterFrame === undefined) throw new Error("INVALID_VIDEO_RECEIPT");
    registerIndex(previous.releaseRegisterFrame, job.clip);
    selected ??= previous.releaseRegisterFrame;
  }
  if (selected === undefined) return {};
  if (selected !== previous?.releaseRegisterFrame) {
    writeJson(job, registerFile, {
      kind: "battle-video-release-register", version: 1, clip: job.clip, releaseRegisterFrame: selected,
    });
  }
  return { releaseRegisterFrame: selected, releaseRegister: taskRelative(job, frameNames[selected]) };
}

function differingPixels(a: PngImage, b: PngImage): number {
  let changed = 0;
  for (let p = 0; p < a.rgba.length; p += 4) {
    if (a.rgba.readUInt32BE(p) !== b.rgba.readUInt32BE(p)) changed++;
  }
  return changed;
}

async function processVideo(
  job: Job, recipe: FrameRecipe, raw: Buffer, approved: Awaited<ReturnType<typeof processApprovedFrame>>, decoder: VideoDecoder, signal?: AbortSignal,
): Promise<BattleVideoProcessReceipt> {
  const { frames: decoded, tail, video, sampledFrames, tailFrame } = await decodeBattleVideo(decoder, taskPath(job, rawFile), signal);
  const { isBackground } = validateChromaKey(BATTLE_CHROMA_KEY, recipe.palette);
  for (const image of decoded) cleanAlpha(image, true, isBackground);
  const candidates = clipColors(approved.keyed, decoded, recipe.palette);
  const scale = async (colors: readonly string[]) => {
    const frames: PngImage[] = [];
    for (const image of decoded) frames.push(await scaleBattleFrame(image, colors, signal));
    return frames;
  };
  let frames = await scale([...recipe.palette, ...candidates]);
  const addedColors = usedClipColors(frames, candidates);
  const palette = [...recipe.palette, ...addedColors];
  if (addedColors.length !== candidates.length) frames = await scale(palette);
  const frameChecks = frames.map(frame => measureBattleFrame(frame, palette));
  if (frameChecks.some(frame => !frame.ok)) throw new Error("CHECK_FAILED");
  const closing = await processBattleFrame(tail, palette, signal);
  const [w] = BATTLE_FRAME_SIZE;
  const atlas = newImage(...BATTLE_VIDEO_ATLAS_SIZE);
  const paths = frameNames.map((name, i) => {
    blitNearest(atlas, frames[i], i * w, 0, 1);
    writeBytes(job, name, encodePng(frames[i]));
    return taskRelative(job, name);
  });
  writeBytes(job, "atlas.png", encodePng(atlas));
  const loop = job.clip !== "release_forward";
  const fps = BATTLE_VIDEO_PLAYBACK_FPS;
  const playbackSeconds = VIDEO_FRAME_COUNT / fps;
  writeBytes(job, "preview.apng", encodeApng(frames.map(image => ({ image, delay: [1, fps] })), loop));
  // GIF stores whole centiseconds. Round the frame boundaries to preserve the total playback time.
  const finalGifDelay = Math.round(100 * playbackSeconds) - Math.round(100 * (VIDEO_FRAME_COUNT - 1) / fps);
  writeBytes(job, "preview.gif", await encodeBattleVideoGif(decoder, taskPath(job, "preview.apng"), loop, finalGifDelay, signal));
  writeBytes(job, "tail-check.png", encodePng(closing));
  const result: BattleVideoProcessReceipt = {
    kind: "battle-video", version: 1, clip: job.clip, ...checks,
    firstFrame: recipe.firstFrame, palette: recipe.palette, addedColors,
    atlas: taskRelative(job, "atlas.png"), preview: taskRelative(job, "preview.apng"), gif: taskRelative(job, "preview.gif"), frames: paths,
    raw: taskRelative(job, rawFile), sourceSha256: sha256(raw),
    sampledFrames, tailFrame, fps, playbackSeconds,
    tailCheck: taskRelative(job, "tail-check.png"), frameChecks, tailValidation: measureBattleFrame(closing, palette),
    tailVsFirst: differingPixels(closing, frames[0]), tailVsApproved: differingPixels(closing, approved.small),
    sampledEndVsFirst: differingPixels(frames[VIDEO_FRAME_COUNT - 1], frames[0]),
    uniqueOutputs: new Set(frames.map(frame => sha256(frame.rgba))).size, video,
  };
  writeJson(job, processFile, result);
  return result;
}

function completedProcess(job: Job, bytes: Buffer): BattleVideoProcessReceipt | undefined {
  const receipt = restoreRecipe(job, processFile, "battle-video") as BattleVideoProcessReceipt | undefined;
  if (!receipt) return undefined;
  if (receipt.raw !== taskRelative(job, rawFile) || receipt.sourceSha256 !== sha256(bytes) ||
    receipt.atlas !== taskRelative(job, "atlas.png") || receipt.preview !== taskRelative(job, "preview.apng") ||
    receipt.gif !== taskRelative(job, "preview.gif") ||
    receipt.tailCheck !== taskRelative(job, "tail-check.png") || !Array.isArray(receipt.frames) ||
    receipt.frames.length !== VIDEO_FRAME_COUNT || receipt.frames.some((file, i) => file !== taskRelative(job, frameNames[i])) ||
    !["atlas.png", "preview.apng", "preview.gif", "tail-check.png", ...frameNames].every(file => checkedPath(job.workspace, taskPath(job, file), "file"))) {
    throw new Error("INVALID_VIDEO_RECEIPT");
  }
  return receipt;
}

type TaskPayload = { id?: unknown; status?: unknown; content?: { video_url?: unknown } };
type TaskResponse = { status: number; payload?: TaskPayload };

function withTimeout(signal: AbortSignal | undefined, ms: number) {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function requestArk(
  endpoint: string, key: string, submit: object | undefined, fetcher: typeof fetch, signal?: AbortSignal,
): Promise<TaskResponse> {
  try {
    signal?.throwIfAborted();
    const response = await fetcher(endpoint, {
      method: submit ? "POST" : "GET", redirect: "error",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: submit && JSON.stringify(submit), signal: withTimeout(signal, 50_000),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return { status: response.status };
    }
    const payload = JSON.parse((await readDownloadBody(response, MAX_METADATA_BYTES)).toString("utf8")) as TaskPayload;
    return { status: response.status, payload };
  } catch {
    signal?.throwIfAborted();
    throw new Error(submit ? "VIDEO_SUBMIT_UNCERTAIN" : "VIDEO_POLL_UNAVAILABLE");
  }
}

async function downloadMp4(value: unknown, fetcher: typeof fetch, signal?: AbortSignal): Promise<Buffer> {
  try {
    signal?.throwIfAborted();
    if (typeof value !== "string") throw new Error();
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error();
    const response = await fetcher(url, { method: "GET", signal: withTimeout(signal, 120_000), redirect: "error" });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new Error();
    }
    const bytes = await readDownloadBody(response, MAX_DOWNLOAD_BYTES);
    if (!isMp4(bytes)) throw new Error();
    return bytes;
  } catch {
    signal?.throwIfAborted();
    throw new Error("BAD_VIDEO_DOWNLOAD");
  }
}

async function pollVideo(
  endpoint: string, key: string, taskId: string, dependencies: Dependencies, signal?: AbortSignal,
): Promise<Buffer> {
  const fetcher = dependencies.fetch ?? fetch;
  const timeout = AbortSignal.timeout(dependencies.pollTimeoutMs ?? 12 * 60_000);
  const polling = signal ? AbortSignal.any([timeout, signal]) : timeout;
  const url = endpoint + "/" + encodeURIComponent(taskId);
  try {
    while (!polling.aborted) {
      let response: TaskResponse | undefined;
      try {
        response = await requestArk(url, key, undefined, fetcher, polling);
      } catch (error) {
        if (polling.aborted) throw error;
      }
      polling.throwIfAborted();
      const task = response?.payload;
      if (task?.id !== undefined && task.id !== taskId) throw new Error("TASK_MISMATCH");
      if (task?.status === "succeeded") return await downloadMp4(task.content?.video_url, fetcher, signal);
      if (["failed", "expired", "cancelled"].includes(String(task?.status))) throw new Error("VIDEO_TASK_FAILED");
      if (response && [401, 403, 404].includes(response.status)) throw new Error("VIDEO_POLL_REJECTED");
      await delay(dependencies.pollMs ?? 8000, undefined, { signal: polling });
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (!timeout.aborted) throw error;
  }
  throw new Error("VIDEO_TASK_PENDING");
}

async function configFor(pi: ArtSettingsSource, dependencies: Dependencies) {
  return dependencies.getConfig ? dependencies.getConfig(pi) : loadArkConfig(pi);
}

export async function runBattleVideoTool(
  pi: ArtSettingsSource, ctx: ArtToolContext, params: BattleVideoParams, signal: AbortSignal | undefined,
  dialog: ConsentDialog, dependencies: Dependencies = {},
): Promise<BattleVideoResult> {
  const { action, clip } = params;
  if (!VIDEO_CLIPS.includes(clip)) throw new Error("INVALID_BATTLE_VIDEO_CLIP");
  if (!["generate", "process", "check"].includes(action)) throw new Error("INVALID_BATTLE_VIDEO_ACTION");
  const base = { type: "battle_video", action, clip } as const;
  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  registerIndex(params.releaseRegisterFrame, clip);
  if (params.releaseRegisterFrame !== undefined && action !== "process") throw new Error("INVALID_RELEASE_REGISTER_FRAME");
  if (params.taskId !== undefined && (action !== "check" || params.source || !validTaskId(params.taskId))) {
    throw new Error("INVALID_TASK_ID");
  }
  if (action === "check" && params.source) {
    const palette = getPalette(workspace, mod, params.palette);
    if (!palette) throw new Error("PALETTE_REQUIRED");
    const path = modFile(workspace, mod, params.source, ".png");
    const source = portablePath(workspace, path);
    const jobDir = dirname(path);
    if (basename(path) === "atlas.png" && basename(jobDir).startsWith("battle-video-")) {
      const receipt = readJson({ workspace, mod, job: jobDir, clip }, processFile) as Partial<BattleVideoProcessReceipt> | undefined;
      if (receipt?.atlas === source && receipt.clip === clip && Array.isArray(receipt.addedColors)) {
        palette.push(...receipt.addedColors);
      }
    }
    const check = checkAtlas(decodePng(readRequired(workspace, path)), palette);
    return check.issues.length ? { ...base, ok: false, code: "CHECK_FAILED", source, check } : { ...base, ok: true, source, check };
  }
  if (action === "generate" && params.source) throw new Error("INVALID_BATTLE_VIDEO_SOURCE");
  const job: Job = { workspace, mod, clip, job: jobPath(workspace, mod, `battle-video-${clip}-`, params.name) };
  const trace: Trace = {};
  const fail = (code: string): BattleVideoResult => ({ ...base, ...trace, ok: false, code });
  if (activeJobs.has(job.job)) return fail("OUTPUT_BUSY");
  if (signal?.aborted) return fail("CANCELLED");
  if (action === "generate" && checkedPath(workspace, job.job, "directory")) {
    trace.taskId = readTaskId(job);
    if (checkedPath(workspace, taskPath(job, requestFile), "file")) trace.request = taskRelative(job, requestFile);
    if (checkedPath(workspace, taskPath(job, rawFile), "file")) trace.raw = taskRelative(job, rawFile);
    return fail(trace.taskId ? "EXISTING_TASK" : "OUTPUT_EXISTS");
  }
  const original = action === "process" && params.source ? modFile(workspace, mod, params.source, ".mp4") : undefined;
  const existingJob = checkedPath(workspace, job.job, "directory");
  const input = action === "generate" || (original && !existingJob) ? initialFrame(job, params.firstFrame, params.palette) : undefined;
  const prompt = action === "generate" ? requireArtPrompt(params.prompt) : undefined;
  activeJobs.add(job.job);
  let reserved = false;
  let durable = false;
  try {
    let raw = readBytes(job, rawFile, MAX_DOWNLOAD_BYTES);
    if (raw) trace.raw = taskRelative(job, rawFile);
    trace.taskId = readTaskId(job);
    if (params.taskId !== undefined && params.taskId !== trace.taskId) throw new Error("TASK_MISMATCH");
    const request = restoreRecipe(job, requestFile, "ark-battle-video-request") as VideoRequest | undefined;
    const localInput = restoreRecipe(job, "input.json", "battle-video-local-input") as LocalInputReceipt | undefined;
    if (request) trace.request = taskRelative(job, requestFile);
    if (action === "check" && !trace.taskId && !raw) return fail(request ? "VIDEO_TASK_ID_MISSING" : "MISSING_VIDEO_JOB");

    const findDecoder = dependencies.findDecoder ?? findVideoDecoder;
    let approved: Awaited<ReturnType<typeof processApprovedFrame>> | undefined;
    let decoder: VideoDecoder | undefined;
    let recipe: FrameRecipe | undefined;
    if (action === "generate") {
      if (!input || prompt === undefined) throw new Error("INVALID_VIDEO_RECEIPT");
      decoder = await findDecoder(signal);
      approved = await processApprovedFrame(input.image, input.recipe.palette, signal);
      const config = await configFor(pi, dependencies);
      reserved = reserveJob(workspace, job.job);
      if (!reserved) return fail("OUTPUT_EXISTS");
      const consent = await askAssetPermissionResult(ctx, config, { ...dialog, signal },
        { provider: "ark", operation: "video", model: config.models.video });
      if (consent === "cancelled") return fail("ARK_GENERATION_CANCELLED_BY_PLAYER");
      if (consent !== "confirmed" || signal?.aborted) return fail("ARK_GENERATION_NOT_CONFIRMED");

      const endpoint = config.baseUrl + "/contents/generations/tasks";
      const generation = { model: config.models.video, ...paramsForVideo };
      const text = { type: "text", text: prompt };
      const roles = ["first_frame", "last_frame"];
      const uri = imageUri(input.bytes);
      const approvedRecipe = input.recipe;
      recipe = approvedRecipe;
      writeBytes(job, firstFrameFile, input.bytes);
      writeJson(job, requestFile, {
        kind: "ark-battle-video-request", version: 1, clip, ...approvedRecipe, endpoint, region: config.region,
        billing: config.billing, ...generation, content: [
          text, ...roles.map(role => ({ type: "image_url", role, path: approvedRecipe.firstFrame,
            snapshot: taskRelative(job, firstFrameFile), size: BATTLE_SOURCE_SIZE })),
        ],
      });
      // The request receipt prevents resubmission even if the POST result is lost.
      durable = true;
      trace.request = taskRelative(job, requestFile);
      const created = await requestArk(endpoint, config.apiKey, {
        ...generation, content: [text, ...roles.map(role => ({ type: "image_url", role, image_url: { url: uri } }))],
      }, dependencies.fetch ?? fetch, signal);
      if (!created.payload) return fail("VIDEO_SUBMIT_REJECTED");
      if (!validTaskId(created.payload.id)) return fail("VIDEO_SUBMIT_UNCERTAIN");
      trace.taskId = created.payload.id;
      writeBytes(job, "task-id.txt", Buffer.from(`${trace.taskId}\n`));
      raw = await pollVideo(endpoint, config.apiKey, trace.taskId, dependencies, signal);
    } else if (raw) {
      if (!isMp4(raw)) throw new Error("INVALID_VIDEO_SOURCE");
      if (original && sha256(readRequired(workspace, original, MAX_DOWNLOAD_BYTES)) !== sha256(raw)) throw new Error("OUTPUT_CONFLICT");
      const result = completedProcess(job, raw);
      if (result) {
        checkJobPalette(job, result, params);
        return { ...result, ...base, ...trace, ...selectedRegister(job, params.releaseRegisterFrame),
          ok: true, path: result.atlas, receipt: taskRelative(job, processFile) };
      }
    } else if (action === "check") {
      if (!request || !trace.taskId) throw new Error("MISSING_VIDEO_JOB");
      const config = await configFor(pi, dependencies);
      const endpoint = config.baseUrl + "/contents/generations/tasks";
      if (request.endpoint !== endpoint || request.region !== config.region || request.billing !== config.billing) {
        throw new Error("TASK_REGION_MISMATCH");
      }
      raw = await pollVideo(endpoint, config.apiKey, trace.taskId, dependencies, signal);
    } else {
      if (!original) throw new Error("BATTLE_VIDEO_SOURCE_REQUIRED");
      trace.raw = portablePath(workspace, original);
      raw = readRequired(workspace, original, MAX_DOWNLOAD_BYTES);
      if (!isMp4(raw)) throw new Error("INVALID_VIDEO_SOURCE");
      if (localInput) {
        if (localInput.sourceSha256 !== sha256(raw)) throw new Error("OUTPUT_CONFLICT");
      } else {
        if (existingJob || !input) throw new Error("OUTPUT_EXISTS");
        reserved = reserveJob(workspace, job.job);
        if (!reserved) return fail("OUTPUT_EXISTS");
        recipe = input.recipe;
        writeBytes(job, firstFrameFile, input.bytes);
        writeJson(job, "input.json", { kind: "battle-video-local-input", version: 1, clip, ...recipe, sourceSha256: sha256(raw) });
        durable = true;
      }
    }

    writeBytes(job, rawFile, raw);
    trace.raw = taskRelative(job, rawFile);
    recipe ??= request ?? localInput;
    if (!recipe) throw new Error("INVALID_VIDEO_RECEIPT");
    if (!input) checkJobPalette(job, recipe, params);
    const originalImage = input?.image ?? restoreApprovedFrame(job);
    const result = await processVideo(job, recipe, raw,
      approved ?? await processApprovedFrame(originalImage, recipe.palette, signal),
      decoder ?? await findDecoder(signal), signal);
    return { ...result, ...base, ...trace, ...selectedRegister(job, params.releaseRegisterFrame),
      ok: true, path: result.atlas, receipt: taskRelative(job, processFile) };
  } catch (error) {
    return fail(failureCode(error, action === "generate" && !trace.raw ? "GENERATION_FAILED" : "PROCESS_FAILED", signal));
  } finally {
    if (reserved && !durable) {
      try { rmdirSync(job.job); } catch (error) {
        if (!["ENOENT", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      }
    }
    activeJobs.delete(job.job);
  }
}
