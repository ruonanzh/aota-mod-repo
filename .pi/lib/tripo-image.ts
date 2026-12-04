// Adapted from probably-stolen-mod-repo at 54bf2b5.
const CANCELLED_NEXT = "Retrieve the existing task when ready.";

const NET_TIMEOUT_MS = 30_000;

const DOWNLOAD_TIMEOUT_MS = 120_000;

export const MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024;

export const IMAGE_MODEL = "chat_image_2.5_flare";

export class ImageError extends Error {
  public code: string;
  public next?: string;

  constructor(code: string, message: string, next?: string) {
    super(message);
    this.code = code;
    this.next = next;
  }
}

type Fetch = typeof fetch;

function abortSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function fetchWithTimeout(fetchImpl: Fetch, url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  try {
    signal?.throwIfAborted();
    return await fetchImpl(url, { ...init, signal: abortSignal(signal, timeoutMs) });
  } catch (error) {
    if (signal?.aborted) throw new ImageError("CANCELLED", "image generation was cancelled", CANCELLED_NEXT);
    const name = String((error as Error)?.name);
    if (name === "TimeoutError" || name === "AbortError")
      throw new ImageError("NETWORK", `no answer from ${new URL(url).host} within ${Math.round(timeoutMs / 1000)}s`, "check the network, VPN, or proxy, then retry");
    throw new ImageError("NETWORK", `request to ${new URL(url).host} failed: ${(error as Error).message}`, "check the network, then retry");
  }
}

async function readResponse<T>(response: Response, url: string, read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ImageError) throw error;
    if (signal?.aborted) throw new ImageError("CANCELLED", "image generation was cancelled", CANCELLED_NEXT);
    throw new ImageError("NETWORK", `request to ${new URL(response.url || url).host} failed: ${(error as Error).message}`, "check the network, then retry");
  }
}

function tripoApi(baseUrl: string, key: string, fetchImpl: Fetch, signal?: AbortSignal) {
  return async (endpoint: string, body?: unknown): Promise<any> => {
    const url = baseUrl + endpoint;
    const response = await fetchWithTimeout(fetchImpl, url, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, NET_TIMEOUT_MS, signal);
    const text = await readResponse(response, url, () => response.text(), signal);
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ImageError("BAD_RESPONSE", `Tripo returned non-JSON (HTTP ${response.status}): ${text.slice(0, 200)}`, "retry or check the API status");
    }
    if (response.status === 429 || json?.code === 2000)
      throw new ImageError("TRIPO_RATE_LIMIT", "the image generation concurrency limit was reached", "wait 30-60 seconds before the next call. Do not retry in a loop.");
    if (!response.ok || json?.code !== 0)
      throw new ImageError("TRIPO_API_ERROR", `Tripo HTTP ${response.status}, code=${json?.code}: ${json?.message ?? text.slice(0, 200)}`, "fix the reported API problem before retrying");
    return json.data;
  };
}

async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new ImageError("CANCELLED", "image generation was cancelled", CANCELLED_NEXT);
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ImageError("CANCELLED", "image generation was cancelled", CANCELLED_NEXT));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
  });
}

async function waitForTask(api: (endpoint: string) => Promise<any>, id: string, pollMs: number, timeoutMs: number, signal?: AbortSignal): Promise<any> {
  const started = Date.now();
  for (;;) {
    const data = await api(`/tasks/${id}`);
    const status = String(data?.status);
    if (status === "success") return data;
    if (["failed", "banned", "expired", "cancelled"].includes(status))
      throw new ImageError("TASK_FAILED", `task ${id} ended as ${status}: ${JSON.stringify(data?.task ?? data).slice(0, 300)}`, `inspect the task, then retry or reuse task=${id} after fixing the problem`);
    if (Date.now() - started > timeoutMs) {
      const limit = timeoutMs < 1000 ? `${timeoutMs} milliseconds` : `${Math.ceil(timeoutMs / 1000)} seconds`;
      throw new ImageError("TASK_TIMEOUT", `task ${id} did not finish within ${limit}`, `reuse task=${id} later instead of paying for a new image`);
    }
    await sleep(pollMs, signal);
  }
}

function pickUrl(output: unknown): string | null {
  for (const value of Object.values((output ?? {}) as Record<string, unknown>))
    if (typeof value === "string" && value.startsWith("http")) return value;
  return null;
}

function tooLargeDownload(task: string | null, detail: string): ImageError {
  return new ImageError("BAD_DOWNLOAD", `the download for task ${task} ${detail}`, `reuse task=${task} or generate a new image`);
}

export async function readDownloadBody(response: Response, limitBytes: number, task: string | null): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > limitBytes)
    throw tooLargeDownload(task, `declares ${declared} bytes, over the ${limitBytes} byte download cap`);
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limitBytes) {
        await reader.cancel().catch(() => {});
        throw tooLargeDownload(task, `passed ${total} bytes, over the ${limitBytes} byte download cap`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export function validTaskId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export async function requestConceptImage(options: {
  baseUrl: string;
  apiKey: string;
  prompt?: string;
  taskId?: string;
  signal?: AbortSignal;
  recordTask: (id: string) => Promise<void>;
  fetchImpl?: Fetch;
  pollMs?: number;
}): Promise<Buffer> {
  const { baseUrl, apiKey, prompt, signal, recordTask, fetchImpl = fetch, pollMs = 2000 } = options;
  const api = tripoApi(baseUrl, apiKey, fetchImpl, signal);
  let id = options.taskId;
  if (!id) {
    const created = await api("/generation/text-to-image", {
      prompt, model: IMAGE_MODEL, background: "transparent", output_format: "png",
    });
    if (!validTaskId(created?.task_id)) throw new ImageError("NO_TASK_ID", "Tripo returned no valid task ID.");
    id = created.task_id as string;
  }
  if (!validTaskId(id)) throw new ImageError("INVALID_TASK_ID", "Invalid task ID.");
  await recordTask(id);
  const done = await waitForTask(api, id, pollMs, 900_000, signal);
  const url = pickUrl(done?.output);
  if (!url || !/^https:\/\//i.test(url)) throw new ImageError("BAD_DOWNLOAD", "The task returned no HTTPS image URL.");
  const response = await fetchWithTimeout(fetchImpl, url, {}, DOWNLOAD_TIMEOUT_MS, signal);
  if (!response.ok) throw new ImageError("BAD_DOWNLOAD", "The image download failed.");
  return readResponse(response, url, () => readDownloadBody(response, MAX_DOWNLOAD_BYTES, id), signal);
}
