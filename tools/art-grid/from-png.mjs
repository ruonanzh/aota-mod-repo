#!/usr/bin/env node
// Adapted from Probably Stolen at 54bf2b5. AOTA reference grids preserve binary alpha.
import { readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { basename } from "node:path";
import { decodePng } from "../../.pi/lib/art-png.ts";

// Lowercase e, p and s can start reserved words on grid rows.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdfghijklmnoqrtuvwxyz0123456789!@$%&+*?:";

const hexOf = (red, green, blue) =>
  `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`;

export function gridFromPng(image) {
  const pixels = [];
  const counts = new Map();
  for (let y = 0; y < image.height; y += 1) {
    const row = [];
    for (let x = 0; x < image.width; x += 1) {
      const at = (y * image.width + x) * 4;
      const alpha = image.rgba[at + 3];
      if (alpha !== 0 && alpha !== 255) throw new Error(`Partial alpha at (${x},${y}). Grid references require binary alpha.`);
      if (alpha === 0) {
        row.push(null);
        continue;
      }
      const hex = hexOf(image.rgba[at], image.rgba[at + 1], image.rgba[at + 2]);
      row.push(hex);
      counts.set(hex, (counts.get(hex) ?? 0) + 1);
    }
    pixels.push(row);
  }
  if (counts.size > ALPHABET.length)
    throw new Error(`${counts.size} colours, but this exporter has ${ALPHABET.length} keys`);
  const colours = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || (a < b ? -1 : 1));
  const key = new Map(colours.map((hex, at) => [hex, ALPHABET[at]]));
  const rows = pixels.map((row) => row.map((hex) => (hex === null ? "." : key.get(hex))).join(""));
  return { rows, colours, key, width: image.width, height: image.height };
}

export function spriteTextFromPng(image, name) {
  const grid = gridFromPng(image);
  const lines = [
    `# ${name}: ${grid.width}x${grid.height}, reference crop.`,
    "# Each key is a visible colour from the source PNG. Transparent RGB is omitted.",
    `palette ${name}`,
    `  . = transparent`,
    ...grid.colours.map((hex) => `  ${grid.key.get(hex)} = ${hex}`),
    `sprite ${name} ${grid.width}x${grid.height}`,
    ...grid.rows.map((row) => `  ${row}`),
    `end`,
  ];
  return `${lines.join("\n")}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [input, output, name = basename(input ?? "", ".png")] = process.argv.slice(2);
    if (!input?.endsWith(".png") || !output?.endsWith(".sprite") || !/^[A-Za-z0-9_-]+$/.test(name)) {
      throw new Error("Usage: node tools/art-grid/from-png.mjs <input.png> <output.sprite> [block-name]");
    }
    const text = spriteTextFromPng(decodePng(readFileSync(input)), name);
    const temp = `${output}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, text, { flag: "wx" });
      renameSync(temp, output);
    } finally {
      rmSync(temp, { force: true });
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
