// Convert a framed, transparent champion portrait using the project's unfake build.
import { execFile } from "node:child_process";
import { link, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { decodePng, readPngSize } from "../../.pi/lib/art-png.ts";
import { checkDimensions } from "../art-grid/grid.ts";

import { executable, readPalette } from "./native.mjs";

const run = promisify(execFile);
const width = 172;
const height = 212;

async function convert(args) {
  if (args.length !== 3) throw new Error("Usage: node tools/art-portrait/convert.mjs <portrait-crop.png> <palette.txt> <portrait.png>");
  const [source, palette, output] = args.map((arg) => resolve(arg));
  const { width: w, height: h } = readPngSize(await readFile(source));
  checkDimensions(w, h);
  if (w < width || w * height !== h * width) {
    throw new Error(`Frame a transparent crop at the 172:212 aspect ratio, at least 172 x 212 px. Input is ${w} x ${h} px.`);
  }
  const colors = await readPalette(palette);
  const allowed = new Set(colors);
  const binary = executable();
  const work = await mkdtemp(join(dirname(output), ".unfake-"));
  try {
    const paletteFile = join(work, "palette.txt");
    await writeFile(paletteFile, colors.join("\n") + "\n");
    const quantize = (input, out) => run(binary, ["quantize", input, "--palette", paletteFile, "-o", out], { windowsHide: true });
    const target = join(work, "portrait.png");
    if (w === width) {
      await quantize(source, target);
    } else {
      const mapped = join(work, "mapped.png");
      const small = join(work, "small.png");
      await quantize(source, mapped);
      // The artist has already framed the image. Keep that origin and scale.
      await run(binary, ["downscale", mapped, "-s", String(w / width), "-m", "nearest", "--no-align", "--no-elastic", "-o", small], { windowsHide: true });
      await quantize(small, target);
    }
    const img = decodePng(await readFile(target));
    if (img.width !== width || img.height !== height) throw new Error(`unfake produced ${img.width} x ${img.height} px. Reframe the input crop.`);
    let clear = 0;
    for (let i = 0; i < img.rgba.length; i += 4) {
      if (img.rgba[i + 3] === 0) clear++;
      else if (!allowed.has("#" + img.rgba.toString("hex", i, i + 3))) throw new Error("A visible pixel falls outside the supplied palette.");
    }
    if (clear === 0 || clear === width * height) throw new Error("The portrait needs both visible pixels and a transparent background.");
    await link(target, output);
    console.log(`Wrote ${output} (172 x 212 px, ${allowed.size} palette entries, ${clear} transparent pixels).`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
convert(process.argv.slice(2)).catch((error) => {
  console.error(error.code === "EEXIST" ? "The output file already exists. Choose a new output name." : error.message);
  process.exitCode = 1;
});
