import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { executable } from "../../tools/art-portrait/native.mjs";
import { decodePng, encodePng, type PngImage } from "./art-png.ts";

const run = promisify(execFile);

export async function unfakePixels(
  image: PngImage,
  scale: number,
  palette?: readonly string[],
  signal?: AbortSignal,
  reserveColor?: string,
): Promise<PngImage> {
  signal?.throwIfAborted();
  if (scale === 1 && !palette) return image;
  const binary = executable();
  const work = await mkdtemp(join(tmpdir(), "aota-unfake-"));
  const input = join(work, "input.png");
  const paletteFile = join(work, "palette.txt");
  try {
    await writeFile(input, encodePng(image), { signal });
    const exec = (args: string[]) => run(binary, args, { signal, windowsHide: true });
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
  } finally {
    await rm(work, { force: true, recursive: true, maxRetries: 3 });
  }
}
