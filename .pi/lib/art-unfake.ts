import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { executable } from "../../tools/art-portrait/native.mjs";
import { decodePng, encodePng, type PngImage } from "./art-png.ts";

const run = promisify(execFile);

async function withUnfake<T>(
  signal: AbortSignal | undefined,
  fn: (work: string, exec: (args: string[]) => Promise<unknown>) => Promise<T>,
): Promise<T> {
  signal?.throwIfAborted();
  const binary = executable();
  const work = await mkdtemp(join(tmpdir(), "aota-unfake-"));
  try {
    return await fn(work, args => run(binary, args, { signal, windowsHide: true }));
  } finally {
    await rm(work, { force: true, recursive: true, maxRetries: 3 });
  }
}

export async function unfakeVisiblePalette(image: PngImage, signal?: AbortSignal): Promise<string[]> {
  const pixels = Buffer.alloc(image.rgba.length);
  let length = 0;
  for (let offset = 0; offset < image.rgba.length; offset += 4) {
    if (image.rgba[offset + 3] === 0) continue;
    image.rgba.copy(pixels, length, offset, offset + 4);
    length += 4;
  }
  if (length === 0) return [];

  return withUnfake(signal, async (work, exec) => {
    const input = join(work, "visible.png");
    const manifest = join(work, "quantize.json");
    await writeFile(input, encodePng({ width: length / 4, height: 1, rgba: pixels.subarray(0, length) }), { signal });
    await exec(["quantize", input, "-c", "16", "-o", join(work, "reduced.png"), "--manifest", manifest]);
    const data = JSON.parse(await readFile(manifest, { encoding: "utf8", signal })) as { quantize?: { palette?: unknown } };
    const palette = data.quantize?.palette;
    if (!Array.isArray(palette) || palette.length < 1 || palette.length > 16 ||
      !palette.every(color => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color))) {
      throw new Error("INVALID_UNFAKE_PALETTE");
    }
    return palette;
  });
}

export async function unfakePixels(
  image: PngImage,
  scale: number,
  palette?: readonly string[],
  signal?: AbortSignal,
  reserveColor?: string,
): Promise<PngImage> {
  signal?.throwIfAborted();
  if (scale === 1 && !palette) return image;
  return withUnfake(signal, async (work, exec) => {
    const input = join(work, "input.png");
    const paletteFile = join(work, "palette.txt");
    await writeFile(input, encodePng(image), { signal });
    const quantize = async (source: string, name: string) => {
      const output = join(work, name);
      const reserve = reserveColor ? ["--reserve-color", reserveColor] : [];
      await exec(["quantize", source, "--palette", paletteFile, ...reserve, "-o", output]);
      return output;
    };
    let result = input;
    if (palette) {
      await writeFile(paletteFile, palette.join("\n") + "\n", { signal });
      result = await quantize(result, "mapped.png");
    }
    if (scale !== 1) {
      const reduced = join(work, "reduced.png");
      await exec(["downscale", result, "-s", String(scale), "-m", "nearest", "--no-align", "--no-elastic", "-o", reduced]);
      result = palette ? await quantize(reduced, "final.png") : reduced;
    }
    return decodePng(await readFile(result, { signal }));
  });
}
