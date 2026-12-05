import { setTimeout as delay } from "node:timers/promises";
import { MESHY_BASE_URLS } from "./meshy.ts";
import { ImageError, MAX_DOWNLOAD_BYTES, readDownloadBody, validTaskId } from "./tripo-image.ts";

const API_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const TASK_TIMEOUT_MS = 15 * 60_000;
const POLL_MS = 5_000;
const MAX_REFERENCE_BYTES = 20_000_000;
const MAX_IMAGE_REDIRECTS = 5;

const IMAGE_MODEL = "gpt-image-2-6-sunburst";
const ASPECT_RATIOS = new Set(["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"]);
const FAILED_STATUSES = new Set(["FAILED", "CANCELED", "CANCELLED", "EXPIRED"]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export const validMeshyTaskId = validTaskId;

export class MeshyImageError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

interface RequestOptions {
  baseUrl: string;
  apiKey: string;
  prompt?: string;
  refs?: readonly string[];
  aspectRatio?: string;
  background?: "transparent" | "opaque";
  taskId?: string;
  signal?: AbortSignal;
  recordTask: (id: string) => Promise<void>;
  fetchImpl?: typeof fetch;
  pollMs?: number;
  maxDownloadBytes?: number;
}

function cancelled(): MeshyImageError {
  return new MeshyImageError("CANCELLED", "The image request was cancelled.");
}

function parseUrl(value: string, base?: string): URL | undefined {
  try {
    const parsed = new URL(value, base);
    if (!parsed.username && !parsed.password) return parsed;
  } catch {
    return undefined;
  }
}

function taskIdFromLocation(value: string | null, baseUrl: string): string | undefined {
  if (!value) return undefined;
  const base = new URL(baseUrl);
  const location = parseUrl(value, baseUrl + "/");
  if (!location || location.origin !== base.origin || location.search || location.hash) return undefined;
  const prefix = base.pathname + "/tasks/";
  if (!location.pathname.startsWith(prefix)) return undefined;
  const id = location.pathname.slice(prefix.length);
  if (validMeshyTaskId(id)) return id;
}

function validReference(value: string): boolean {
  if (value.startsWith("data:")) {
    const separator = value.indexOf(",");
    const mediaType = value.slice(0, separator);
    const body = value.slice(separator + 1);
    return /^data:image\/(?:png|jpe?g|webp);base64$/.test(mediaType)
      && body.length % 4 === 0
      && Buffer.byteLength(body, "base64") <= MAX_REFERENCE_BYTES
      && /^[A-Za-z0-9+/]+={0,2}$/.test(body);
  }
  return parseUrl(value)?.protocol === "https:";
}

function submissionBody(options: RequestOptions) {
  const { prompt, refs = [], aspectRatio = "1:1", background = "transparent" } = options;
  if (!prompt?.trim()) throw new MeshyImageError("INVALID_ARGS", "A nonempty image prompt is required.");
  if (!ASPECT_RATIOS.has(aspectRatio) || (background !== "opaque" && background !== "transparent"))
    throw new MeshyImageError("INVALID_ARGS", "Invalid Meshy image aspect ratio or background.");
  if (refs.length > 5 || refs.some((ref) => !validReference(ref)))
    throw new MeshyImageError("INVALID_ARGS", "Use up to five HTTPS or base64 image references within the Meshy size limit.");
  return {
    prompt,
    ai_model: IMAGE_MODEL,
    aspect_ratio: aspectRatio,
    background,
    ...(refs.length ? { reference_image_urls: refs } : {}),
  };
}

async function request<T>(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  callerSignal: AbortSignal | undefined,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  try {
    init.signal?.throwIfAborted();
    return await read(await fetchImpl(url, init));
  } catch (error) {
    if (callerSignal?.aborted) throw cancelled();
    if (error instanceof MeshyImageError) throw error;
    throw new MeshyImageError("NETWORK", "The Meshy request could not be completed.");
  }
}

function stopReading(response: Response): void {
  void response.body?.cancel().catch(() => {});
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  let value: unknown;
  try {
    value = await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new MeshyImageError("BAD_RESPONSE", "Meshy returned invalid JSON.");
    throw error;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new MeshyImageError("BAD_RESPONSE", "Meshy returned an invalid task response.");
  return value as Record<string, unknown>;
}

function timedSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function retryAfter(response: Response, fallbackMs: number): number {
  const value = response.headers.get("Retry-After");
  if (value === null || !/^\d+$/.test(value)) return fallbackMs;
  return Math.min(Number(value) * 1000, TASK_TIMEOUT_MS);
}

function api(options: RequestOptions) {
  const { baseUrl, apiKey, fetchImpl = fetch } = options;
  return <T>(
    path: string,
    signal: AbortSignal | undefined,
    read: (response: Response) => Promise<T>,
    body?: ReturnType<typeof submissionBody>,
  ) => request(fetchImpl, baseUrl + path, {
    method: body === undefined ? "GET" : "POST",
    headers: new Headers({ Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }),
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: timedSignal(signal, API_TIMEOUT_MS),
  }, options.signal, (response) => {
    if (!response.ok) {
      stopReading(response);
      const code = response.status === 429 ? "MESHY_RATE_LIMIT" : "MESHY_API_ERROR";
      throw new MeshyImageError(code, `Meshy returned HTTP ${response.status}.`);
    }
    return read(response);
  });
}

async function waitForTask(
  callApi: ReturnType<typeof api>,
  id: string,
  initialWait: number,
  pollMs: number,
  signal?: AbortSignal,
): Promise<string> {
  const deadline = AbortSignal.timeout(TASK_TIMEOUT_MS);
  const pollSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let waitMs = initialWait;
  try {
    for (;;) {
      pollSignal.throwIfAborted();
      if (waitMs > 0) await delay(waitMs, undefined, { signal: pollSignal });
      const { task, nextPoll } = await callApi("/tasks/" + id, pollSignal, async (response) => ({
        task: await readJson(response), nextPoll: retryAfter(response, pollMs),
      }));
      if (task.id !== undefined && task.id !== id)
        throw new MeshyImageError("BAD_RESPONSE", "Meshy returned a different task ID.");
      if (task.status === "SUCCEEDED") {
        const urls = (task.output as { image_urls?: unknown } | undefined)?.image_urls;
        if (!Array.isArray(urls) || typeof urls[0] !== "string")
          throw new MeshyImageError("BAD_DOWNLOAD", "Meshy returned no image URL.");
        return urls[0];
      }
      if (typeof task.status === "string" && FAILED_STATUSES.has(task.status))
        throw new MeshyImageError("TASK_FAILED", `The Meshy task ended as ${task.status}.`);
      if (task.status !== "PENDING" && task.status !== "IN_PROGRESS")
        throw new MeshyImageError("BAD_RESPONSE", "Meshy returned an invalid task status.");
      waitMs = nextPoll;
    }
  } catch (error) {
    if (signal?.aborted) throw cancelled();
    if (deadline.aborted) throw new MeshyImageError("TASK_TIMEOUT", "The Meshy task did not finish within 15 minutes.");
    throw error;
  }
}

async function downloadImage(url: string, id: string, options: RequestOptions): Promise<Buffer> {
  const { signal, fetchImpl = fetch, maxDownloadBytes = MAX_DOWNLOAD_BYTES } = options;
  const downloadSignal = timedSignal(signal, DOWNLOAD_TIMEOUT_MS);
  let location = parseUrl(url);
  for (let redirects = 0; redirects <= MAX_IMAGE_REDIRECTS; redirects++) {
    if (location?.protocol !== "https:") break;
    const current = location;
    const result = await request(fetchImpl, current.href, {
      redirect: "manual", credentials: "omit", signal: downloadSignal,
    }, signal, async (response) => {
      if (REDIRECT_STATUSES.has(response.status)) {
        stopReading(response);
        const next = response.headers.get("Location");
        return next ? parseUrl(next, current.href) : undefined;
      }
      if (!response.ok) {
        stopReading(response);
        throw new MeshyImageError("BAD_DOWNLOAD", "The Meshy image download failed.");
      }
      try {
        return await readDownloadBody(response, Math.min(maxDownloadBytes, MAX_DOWNLOAD_BYTES), id);
      } catch (error) {
        stopReading(response);
        if (error instanceof ImageError) throw new MeshyImageError("BAD_DOWNLOAD", "The Meshy image exceeds the download size limit.");
        throw error;
      }
    });
    if (Buffer.isBuffer(result)) {
      if (signal?.aborted) throw cancelled();
      return result;
    }
    location = result;
  }
  throw new MeshyImageError("BAD_DOWNLOAD", "Meshy returned an invalid HTTPS image URL or redirect.");
}

export async function requestMeshyImage(options: RequestOptions): Promise<Buffer> {
  if (!(Object.values(MESHY_BASE_URLS) as readonly string[]).includes(options.baseUrl))
    throw new MeshyImageError("MESHY_CONFIG_INVALID", "Invalid Meshy API site.");
  const { signal, recordTask, pollMs = POLL_MS } = options;
  const callApi = api(options);
  let id = options.taskId;
  let initialWait = 0;
  if (id === undefined) {
    const body = submissionBody(options);
    const created = await callApi(options.refs?.length ? "/image-to-image" : "/text-to-image", signal, async (response) => {
      // The accepted Location can be saved even if cancellation interrupts the body.
      const locationId = taskIdFromLocation(response.headers.get("Location"), options.baseUrl);
      if (locationId) stopReading(response);
      const id = locationId ?? (await readJson(response)).id;
      if (!validMeshyTaskId(id)) throw new MeshyImageError("NO_TASK_ID", "Meshy returned no valid task ID.");
      return { id, initialWait: retryAfter(response, pollMs) };
    }, body);
    id = created.id;
    initialWait = created.initialWait;
  }
  if (!validMeshyTaskId(id)) throw new MeshyImageError("INVALID_TASK_ID", "Invalid Meshy task ID.");
  await recordTask(id);
  const url = await waitForTask(callApi, id, initialWait, pollMs, signal);
  return downloadImage(url, id, options);
}
