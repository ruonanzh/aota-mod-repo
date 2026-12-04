// Usage: node tools/art-grid/render.mjs <source.sprite> <block-name> <output.png>
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { renderAtlas } from "./atlas.mjs";
import { encodeGridPng, parseSpriteSheet, renderSprite } from "./grid.ts";

async function render(args) {
  const [source, selector] = args;
  const output = args.at(-1);
  const atlas = selector === "--atlas";
  if (args.length !== (atlas ? 4 : 3) || extname(source).toLowerCase() !== ".sprite" || extname(output).toLowerCase() !== ".png") {
    throw new Error("Usage: node tools/art-grid/render.mjs <source.sprite> <block-name | --atlas layout.json> <output.png>");
  }
  const sheet = parseSpriteSheet(await readFile(source, "utf8"), source);
  let image;
  if (atlas) {
    image = renderAtlas(sheet, JSON.parse(await readFile(args[2], "utf8")));
  } else {
    const block = sheet.sprites.find((entry) => entry.name === selector);
    if (!block) throw new Error(`No sprite named "${selector}" in ${source}`);
    image = renderSprite(block, block.palette);
  }
  const bytes = encodeGridPng(image);
  const temp = join(dirname(output), `.${basename(output)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temp, bytes, { flag: "wx" });
    await rename(temp, output);
  } finally {
    await rm(temp, { force: true });
  }
  console.log(`Wrote ${output} (${image.width} x ${image.height} px)`);
}

render(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
