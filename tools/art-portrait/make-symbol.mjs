// Produce the small champion symbol from the actual face crop.
import { execFile } from "node:child_process";
import { link, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { decodePng } from "../../.pi/lib/art-png.ts";
import { encodeGridPng } from "../art-grid/grid.ts";
import { executable, readPalette } from "./native.mjs";
import { addOutline } from "./outline.ts";

const run = promisify(execFile);

async function makeSymbol(args) {
  if (args.length !== 4) throw new Error("Usage: node tools/art-portrait/make-symbol.mjs <face.png> <palette.txt> <outline-hex> <symbol.png>");
  const [source, palette, outline, output] = args;
  const face = decodePng(await readFile(source));
  if (face.width !== 48 || face.height !== 48) throw new Error("Use a 48 x 48 px face crop.");
  const colors = await readPalette(palette);
  const hex = outline.toLowerCase();
  if (!colors.includes(hex)) throw new Error("The outline colour must be in the supplied palette.");
  const rgb = Buffer.from(hex.slice(1), "hex");
  const work = await mkdtemp(join(dirname(resolve(output)), ".unfake-symbol-"));
  try {
    const small = join(work, "small.png");
    await run(executable(), ["downscale", resolve(source), "-s", "3", "-m", "nearest", "--no-align", "--no-elastic", "-o", small], { windowsHide: true });
    const image = decodePng(await readFile(small));
    if (image.width !== 16 || image.height !== 16) throw new Error("Expected 16 x 16 px from unfake.");
    const allowed = new Set(colors);
    for (let i = 0; i < image.rgba.length; i += 4) {
      if (image.rgba[i + 3] < 128) image.rgba.fill(0, i, i + 4);
      else {
        image.rgba[i + 3] = 255;
        if (!allowed.has("#" + image.rgba.toString("hex", i, i + 3))) throw new Error("A face pixel is outside the supplied palette.");
      }
    }
    const { image: result, drawn } = addOutline(image, [rgb[0], rgb[1], rgb[2]]);
    if (!drawn) throw new Error("No outline pixels fit. Choose a face crop with visible art and some clear edge pixels.");
    const target = join(work, "outlined.png");
    await writeFile(target, encodeGridPng(result));
    await link(target, resolve(output));
    console.log(`Wrote ${output} (16 x 16 px, ${drawn} exterior outline pixels).`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

makeSymbol(process.argv.slice(2)).catch((error) => {
  console.error(error.code === "EEXIST" ? "The output file already exists. Choose a new output name." : error.message);
  process.exitCode = 1;
});
