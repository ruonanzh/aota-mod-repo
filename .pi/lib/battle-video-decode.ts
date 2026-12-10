import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { PngImage } from "./art-png.ts";
import { BATTLE_SOURCE_SIZE, VIDEO_FRAME_COUNT } from "./champion-battle-geometry.ts";

const run = promisify(execFile);
export { VIDEO_FRAME_COUNT } from "./champion-battle-geometry.ts";
export const VIDEO_SOURCE_SECONDS = 4;
const [sourceWidth, sourceHeight] = BATTLE_SOURCE_SIZE;
const frameBytes = sourceWidth * sourceHeight * 4;

export type VideoDecoder = Readonly<{ ffmpeg: string; ffprobe: string }>;
export type VideoSource = { width: number; height: number; fps: number; duration: number; frameCount: number };

async function available(binary: string, program: keyof VideoDecoder, signal?: AbortSignal): Promise<boolean> {
  try {
    const { stdout } = await run(binary, ["-version"], { signal, windowsHide: true, timeout: 5000, maxBuffer: 64 * 1024 });
    return stdout.startsWith(`${program} version `);
  } catch {
    signal?.throwIfAborted();
    return false;
  }
}

async function verifiedBundledDecoder(names: VideoDecoder, signal?: AbortSignal): Promise<VideoDecoder | undefined> {
  const platform = process.platform === "darwin" && process.arch === "arm64" ? "macos-arm64"
    : process.platform === "win32" && process.arch === "x64" ? "windows-x64" : undefined;
  if (!platform) return undefined;

  const directory = join(import.meta.dirname, "../../vendor/ffmpeg", platform);
  try {
    const manifest = await readFile(join(directory, "checksums.json"), { encoding: "utf8", signal });
    const hashes = JSON.parse(manifest) as Record<string, unknown> | null;
    const verified = await Promise.all(Object.values(names).map(async name => {
      const expected = hashes?.[name];
      if (typeof expected !== "string" || !/^[a-f0-9]{64}$/.test(expected)) return false;
      const bytes = await readFile(join(directory, name), { signal });
      return createHash("sha256").update(bytes).digest("hex") === expected;
    }));
    if (verified.every(Boolean)) return { ffmpeg: join(directory, names.ffmpeg), ffprobe: join(directory, names.ffprobe) };
  } catch {
    signal?.throwIfAborted();
  }
  return undefined;
}

export async function findVideoDecoder(signal?: AbortSignal): Promise<VideoDecoder> {
  signal?.throwIfAborted();
  const ffmpeg = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const ffprobe = process.platform === "win32" ? "ffprobe.exe" : "ffprobe";
  const names = { ffmpeg, ffprobe };
  const bundled = await verifiedBundledDecoder(names, signal);
  const candidates = bundled ? [bundled, names] : [names];
  if (process.platform === "darwin") {
    for (const bin of ["/opt/homebrew/bin", "/usr/local/bin"]) {
      candidates.push({ ffmpeg: join(bin, ffmpeg), ffprobe: join(bin, ffprobe) });
    }
  }
  for (const candidate of candidates) {
    signal?.throwIfAborted();
    const checks = await Promise.all([available(candidate.ffmpeg, "ffmpeg", signal), available(candidate.ffprobe, "ffprobe", signal)]);
    if (checks.every(Boolean)) return candidate;
  }
  throw new Error("VIDEO_DECODER_REQUIRED");
}

type ProbeStream = {
  codec_type?: string; width?: number; height?: number; avg_frame_rate?: string;
  duration?: string; nb_read_frames?: string; sample_aspect_ratio?: string;
};

async function inspectVideo(decoder: VideoDecoder, path: string, signal?: AbortSignal): Promise<VideoSource> {
  let streams: ProbeStream[];
  try {
    const { stdout } = await run(decoder.ffprobe, [
      "-v", "error", "-protocol_whitelist", "file,pipe", "-f", "mov", "-threads", "1", "-count_frames",
      "-show_entries", "stream=codec_type,width,height,avg_frame_rate,nb_read_frames,duration,sample_aspect_ratio",
      "-of", "json", "-i", path,
    ], { signal, windowsHide: true, timeout: 90_000, maxBuffer: 64 * 1024 });
    streams = (JSON.parse(stdout) as { streams: ProbeStream[] }).streams;
    if (!Array.isArray(streams)) throw new Error();
  } catch {
    signal?.throwIfAborted();
    throw new Error("VIDEO_PROBE_FAILED");
  }
  if (streams.some(stream => stream.codec_type === "audio")) throw new Error("VIDEO_SOURCE_HAS_AUDIO");
  const tracks = streams.filter(stream => stream.codec_type === "video");
  if (tracks.length !== 1) throw new Error("VIDEO_SOURCE_TRACKS");
  const { width = 0, height = 0, sample_aspect_ratio, avg_frame_rate, duration, nb_read_frames } = tracks[0];
  if (width < 1 || height < 1 || width > sourceWidth * 2 || height > sourceHeight * 2 ||
    Math.abs(height - width * sourceHeight / sourceWidth) > 2 ||
    (sample_aspect_ratio && !["1:1", "N/A", "0:1"].includes(sample_aspect_ratio))) {
    throw new Error("VIDEO_SOURCE_GEOMETRY");
  }
  const [rate, denominator] = (avg_frame_rate ?? "").split("/").map(Number);
  const fps = rate / denominator;
  const frameCount = Number(nb_read_frames);
  const seconds = Number(duration);
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isSafeInteger(frameCount) || frameCount <= VIDEO_FRAME_COUNT ||
    !Number.isFinite(seconds)) throw new Error("VIDEO_SOURCE_FRAMES");
  // Ark may include one extra source frame for the closing still.
  if (Math.abs(seconds - VIDEO_SOURCE_SECONDS) > Math.max(0.1, 1 / fps)) throw new Error("VIDEO_SOURCE_DURATION");
  return { width, height, fps, duration: seconds, frameCount };
}

export async function decodeBattleVideo(decoder: VideoDecoder, path: string, signal?: AbortSignal) {
  const video = await inspectVideo(decoder, path, signal);
  const tailFrame = video.frameCount - 1;
  const sampledFrames = Array.from({ length: VIDEO_FRAME_COUNT }, (_, i) => Math.round(i * tailFrame / VIDEO_FRAME_COUNT));
  const expression = [...sampledFrames, tailFrame].map(index => `eq(n,${index})`).join("+");
  let rgba: Buffer;
  try {
    const { stdout } = await run(decoder.ffmpeg, [
      "-v", "error", "-nostdin", "-protocol_whitelist", "file,pipe", "-f", "mov", "-threads", "1", "-noautorotate",
      "-i", path, "-map", "0:v:0", "-an",
      "-vf", `select='${expression}',scale=${sourceWidth}:${sourceHeight}:flags=neighbor`,
      "-fps_mode", "passthrough", "-threads", "1", "-pix_fmt", "rgba", "-f", "rawvideo", "pipe:1",
    ], { signal, encoding: "buffer", windowsHide: true, timeout: 120_000, maxBuffer: (VIDEO_FRAME_COUNT + 1) * frameBytes });
    rgba = stdout;
  } catch {
    signal?.throwIfAborted();
    throw new Error("VIDEO_DECODE_FAILED");
  }
  if (rgba.length !== frameBytes * (VIDEO_FRAME_COUNT + 1)) throw new Error("VIDEO_DECODE_FRAMES");
  const frames: PngImage[] = [...sampledFrames, tailFrame].map((_, index) => ({
    width: sourceWidth, height: sourceHeight, rgba: rgba.subarray(index * frameBytes, (index + 1) * frameBytes),
  }));
  const tail = frames.pop()!;
  return { frames, tail, sampledFrames, tailFrame, video };
}

export async function encodeBattleVideoGif(
  decoder: VideoDecoder, apng: string, loop: boolean, finalDelayCentiseconds: number, signal?: AbortSignal,
): Promise<Buffer> {
  try {
    const { stdout } = await run(decoder.ffmpeg, [
      "-v", "error", "-nostdin", "-ignore_loop", "1", "-i", apng,
      "-filter_complex", "split[frames][colors];[colors]palettegen[palette];[frames][palette]paletteuse=dither=none",
      "-fps_mode", "passthrough", "-loop", loop ? "0" : "-1", "-final_delay", String(finalDelayCentiseconds),
      "-f", "gif", "pipe:1",
    ], { signal, encoding: "buffer", windowsHide: true, timeout: 30_000, maxBuffer: 1024 * 1024 });
    return stdout;
  } catch {
    signal?.throwIfAborted();
    throw new Error("VIDEO_PREVIEW_FAILED");
  }
}
