import { setTimeout as delay } from "node:timers/promises";
import { MESHY_BASE_URLS } from "./meshy.ts";
import { ImageError, MAX_DOWNLOAD_BYTES, readDownloadBody, validTaskId } from "./tripo-image.ts";

const API_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const TASK_TIMEOUT_MS = 15 * 60_000;
const POLL_MS = 5_000;
const MAX_IMAGE_REDIRECTS = 5;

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
  taskId: string;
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
  ) => request(fetchImpl, baseUrl + path, {
    method: "GET",
    headers: new Headers({ Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }),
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
  pollMs: number,
  signal?: AbortSignal,
): Promise<string> {
  const deadline = AbortSignal.timeout(TASK_TIMEOUT_MS);
  const pollSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let waitMs = 0;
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
  const { signal, taskId, recordTask, pollMs = POLL_MS } = options;
  if (!validMeshyTaskId(taskId)) throw new MeshyImageError("INVALID_TASK_ID", "Invalid Meshy task ID.");
  await recordTask(taskId);
  const url = await waitForTask(api(options), taskId, pollMs, signal);
  return downloadImage(url, taskId, options);
}
