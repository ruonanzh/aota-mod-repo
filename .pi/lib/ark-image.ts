import type { ArkConfig } from "./ark.ts";
import { decodePng } from "./art-png.ts";
import { readDownloadBody } from "./tripo-image.ts";

export function arkImageParameters(config: ArkConfig, prompt: string, size: readonly [number, number], background: "opaque" | "transparent") {
  return {
    model: config.models.image,
    prompt,
    size: size.join("x"),
    output_format: "png",
    response_format: "b64_json",
    background,
    watermark: false,
  };
}

export async function requestArkImage(
  endpoint: string, apiKey: string, parameters: ReturnType<typeof arkImageParameters>,
  references: readonly string[], signal?: AbortSignal, fetchImage: typeof fetch = fetch,
) {
  const timeout = AbortSignal.timeout(180_000);
  const body = references.length ? { ...parameters, image: references } : parameters;
  const response = await fetchImage(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw new Error("ARK_IMAGE_REQUEST_FAILED");
  }
  try {
    const payload = JSON.parse((await readDownloadBody(response, 32 * 1024 * 1024, null)).toString("utf8"));
    const images = payload?.data;
    if (!Array.isArray(images) || images.length !== 1 || typeof images[0]?.b64_json !== "string") {
      throw new Error("BAD_ARK_IMAGE");
    }
    const bytes = Buffer.from(images[0].b64_json, "base64");
    return { bytes, image: decodePng(bytes) };
  } catch {
    throw new Error("BAD_ARK_IMAGE");
  }
}
