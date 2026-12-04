// Both 16 px symbols use the same final outline pass.
import { execFile } from "node:child_process";
import { link, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { decodePng } from "../../.pi/lib/art-png.ts";
import { encodeGridPng, parseSpriteSheet, renderSprite } from "../art-grid/grid.ts";
import { executable, readPalette } from "./native.mjs";
import { addOutline } from "./outline.ts";

const run = promisify(execFile);

async function fromFace(source, work) {
  const face = decodePng(await readFile(source));
  if (face.width !== 48 || face.height !== 48) throw new Error("Use a 48 x 48 px face crop.");
  const small = join(work, "small.png");
  await run(executable(), ["downscale", resolve(source), "-s", "3", "-m", "nearest", "--no-align", "--no-elastic", "-o", small], { windowsHide: true });
  return decodePng(await readFile(small));
}

async function fromGrid(source, blockName) {
  const sheet = parseSpriteSheet(await readFile(source, "utf8"), source);
  const block = sheet.sprites.find((item) => item.name === blockName);
  if (!block) throw new Error(`No sprite named "${blockName}" in ${source}`);
  if (block.width !== 16 || block.height !== 16) throw new Error("Use a 16 x 16 px Zodiac symbol grid.");
  return renderSprite(block, block.palette);
}

async function makeSymbol(args) {
  const zodiac = args[0] === "--zodiac";
  if (args.length !== (zodiac ? 6 : 4)) {
    throw new Error("Usage: node tools/art-portrait/make-symbol.mjs <face.png | --zodiac source.sprite block-name> <palette.txt> <outline-hex> <symbol.png>");
  }
  const [palette, outline, output] = args.slice(-3);
  const colors = new Set(await readPalette(palette));
  const hex = outline.toLowerCase();
  if (!colors.has(hex)) throw new Error("The outline colour must be in the supplied palette.");
  const rgb = Buffer.from(hex.slice(1), "hex");
  const work = await mkdtemp(join(dirname(resolve(output)), ".symbol-"));
  try {
    const image = zodiac ? await fromGrid(args[1], args[2]) : await fromFace(args[0], work);
    if (image.width !== 16 || image.height !== 16) throw new Error("Expected a 16 x 16 px symbol.");
    let visible = 0;
    for (let i = 0; i < image.rgba.length; i += 4) {
      if (image.rgba[i + 3] < 128) image.rgba.fill(0, i, i + 4);
      else {
        visible++;
        image.rgba[i + 3] = 255;
        if (!colors.has("#" + image.rgba.toString("hex", i, i + 3))) throw new Error("A symbol pixel is outside the supplied palette.");
      }
    }
    if (!visible) throw new Error("The symbol is empty.");
    const { image: result, added, recoloured } = addOutline(image, [rgb[0], rgb[1], rgb[2]]);
    const target = join(work, "outlined.png");
    await writeFile(target, encodeGridPng(result));
    await link(target, resolve(output));
    console.log(`Wrote ${output} (16 x 16 px, ${added} outline pixels added, ${recoloured} canvas-edge pixels recoloured).`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

makeSymbol(process.argv.slice(2)).catch((error) => {
  console.error(error.code === "EEXIST" ? "The output file already exists. Choose a new output name." : error.message);
  process.exitCode = 1;
});
