// Private preview capabilities loaded only by the art profiles.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { decodePng, type PngImage } from "./art-png.ts";
import { checkDimensions, encodeGridPng, parseSpriteSheet, renderSprite } from "../../tools/art-grid/grid.ts";
import { addOutline } from "../../tools/art-portrait/outline.ts";
import { readPalette } from "../../tools/art-portrait/native.mjs";

const run = promisify(execFile);
const pngBlock = (bytes: Buffer) => ({
  type: "image" as const,
  mimeType: "image/png",
  data: bytes.toString("base64"),
});

async function workspaceFile(cwd: string, input: string) {
  const root = await realpath(cwd);
  const file = await realpath(resolve(cwd, input)).catch(() => {
    throw new Error("INVALID_PATH: Supply an existing input file in this workspace.");
  });
  const rel = relative(root, file);
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel))
    throw new Error("INVALID_PATH: Use a file in this workspace.");
  return file;
}

function crop(source: PngImage, x: number, y: number, width: number, height: number, mirror = false) {
  checkDimensions(width, height);
  const rgba = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row++) {
    const sy = y + row;
    if (sy < 0 || sy >= source.height) continue;
    const first = Math.max(0, -x);
    const end = Math.min(width, source.width - x);
    if (end <= first) continue;
    const rowStart = 4 * row * width;
    const sourceStart = 4 * sy * source.width;
    if (!mirror) {
      source.rgba.copy(
        rgba,
        rowStart + 4 * first,
        sourceStart + 4 * (x + first),
        sourceStart + 4 * (x + end),
      );
      continue;
    }
    for (let col = first; col < end; col++) {
      const sx = source.width - 1 - (x + col);
      rgba.writeUInt32BE(source.rgba.readUInt32BE(sourceStart + 4 * sx), rowStart + 4 * col);
    }
  }
  return { width, height, rgba };
}

function ink(value: string | undefined, palette: string[]) {
  const hex = value?.toLowerCase();
  if (!hex || !palette.includes(hex))
    throw new Error("INVALID_OUTLINE: Select an outline colour from the approved palette.");
  const rgb = Buffer.from(hex.slice(1), "hex");
  return [rgb[0], rgb[1], rgb[2]] as const;
}

function failure(reason: string, next: string) {
  return {
    content: [{ type: "text" as const, text: `FAIL: ${reason}\nNEXT: ${next}` }],
    details: { ok: false },
  };
}

export default function artistPreview(pi: ExtensionAPI) {
  pi.registerTool({
    name: "preview_aota_grid",
    exposure: "model-only",
    label: "Preview AOTA Grid",
    description:
      "Render one named Grid block at native size. Check its dimensions, alpha and palette for the requested asset. For Zodiac symbols, show the final outline.",
    parameters: Type.Object({
      grid: Type.String({
        examples: [
          "your_mods/my_mod/.preview/battle-clips.sprite",
          "palette sample\ng = #FDD769\nsprite pose 1x1\ng\nend",
        ],
      }),
      block: Type.String(),
      palette: Type.String(),
      kind: Type.Union([
        Type.Literal("move"),
        Type.Literal("upgrade"),
        Type.Literal("scroll"),
        Type.Literal("zodiac-symbol"),
        Type.Literal("zodiac-move"),
        Type.Literal("frame"),
      ]),
      outline: Type.Optional(Type.String()),
    }),
    async execute(_id, p, _signal, _update, ctx) {
      const palette = await readPalette(await workspaceFile(ctx.cwd, p.palette));
      const candidate = p.grid.trim();
      let grid = p.grid;
      let source: string | undefined;
      if (!/[\r\n]/.test(candidate) && candidate.toLowerCase().endsWith(".sprite")) {
        source = await workspaceFile(ctx.cwd, candidate);
        if (!(await stat(source)).isFile()) throw new Error("INVALID_PATH: Supply an existing input file in this workspace.");
        grid = await readFile(source, "utf8");
      }
      let sheet;
      try {
        sheet = parseSpriteSheet(grid, source);
      } catch (error) {
        throw new Error("INVALID_GRID: " + (error instanceof Error ? error.message : String(error)));
      }
      const block = sheet.sprites.find((b) => b.name === p.block);
      if (!block) throw new Error("INVALID_GRID: Supply a named sprite block.");
      const sides = {
        frame: undefined,
        upgrade: 24,
        "zodiac-symbol": 16,
        move: 48,
        scroll: 48,
        "zodiac-move": 48,
      };
      const side = sides[p.kind];
      if (side && (block.width !== side || block.height !== side))
        return failure(`Expected ${side} x ${side} px.`, "Revise the grid dimensions.");
      let img = renderSprite(block, block.palette);
      const used = new Set<string>();
      let visible = 0;
      for (let at = 0; at < img.rgba.length; at += 4) {
        if (!img.rgba[at + 3]) continue;
        used.add("#" + img.rgba.toString("hex", at, at + 3));
        visible++;
      }
      if (!visible || [...used].some((c) => !palette.includes(c)))
        return failure("Empty grid or colour outside the palette.", "Check the silhouette and palette keys.");
      if (p.kind === "upgrade" && visible !== img.width * img.height)
        return failure("The Upgrade icon has transparent pixels.", "Fill the complete Upgrade canvas.");
      const corners = [0, img.width - 1, img.width * (img.height - 1), img.width * img.height - 1];
      if (p.kind === "scroll" && corners.some((i) => img.rgba[4 * i + 3]))
        return failure("The Scroll has an opaque corner.", "Clear all four corner pixels.");
      if (p.kind === "zodiac-symbol") img = addOutline(img, ink(p.outline, palette)).image;
      return {
        content: [
          {
            type: "text" as const,
            text: `PASS: ${img.width} x ${img.height} px. Input grid: ${visible} opaque pixels, ${used.size} colours.`,
          },
          pngBlock(encodeGridPng(img)),
        ],
        details: { ok: true },
      };
    },
  });
  pi.registerTool({
    name: "preview_aota_portrait",
    exposure: "model-only",
    label: "Preview AOTA Portrait",
    description:
      "Preview a champion portrait, face crop and outlined symbol from a concept image. Use temporary files for conversion.",
    parameters: Type.Object({
      concept: Type.String(),
      palette: Type.String(),
      mirror: Type.Boolean(),
      outline: Type.String(),
      portraitRect: Type.Array(Type.Integer(), { minItems: 4, maxItems: 4 }),
      faceOrigin: Type.Array(Type.Integer(), { minItems: 2, maxItems: 2 }),
    }),
    async execute(_id, p, signal, _update, ctx) {
      const [x, y, w, h] = p.portraitRect,
        [fx, fy] = p.faceOrigin;
      if (w < 172 || h < 212 || w * 212 !== h * 172 || fx < 0 || fy < 0 || fx + 48 > 172 || fy + 48 > 212) {
        throw new Error("INVALID_CROP: Use a 172:212 portrait and an in-bounds 48 x 48 face crop.");
      }
      checkDimensions(w, h);
      const palette = await workspaceFile(ctx.cwd, p.palette);
      ink(p.outline, await readPalette(palette));
      const source = decodePng(await readFile(await workspaceFile(ctx.cwd, p.concept)));
      const framed = crop(source, x, y, w, h, p.mirror);
      const work = await mkdtemp(join(tmpdir(), "aota-artist-"));
      const input = join(work, "input.png"),
        portrait = join(work, "portrait.png"),
        face = join(work, "face.png"),
        small = join(work, "small.png");
      const toolDir = resolve(import.meta.dirname, "../../tools/art-portrait");
      const opts = { signal, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } };
      try {
        await writeFile(input, encodeGridPng(framed));
        await run(process.execPath, [join(toolDir, "convert.mjs"), input, palette, portrait], opts);
        const bytes = await readFile(portrait);
        const facePng = encodeGridPng(crop(decodePng(bytes), fx, fy, 48, 48));
        await writeFile(face, facePng);
        await run(
          process.execPath,
          [join(toolDir, "make-symbol.mjs"), face, palette, p.outline, small],
          opts,
        );
        return {
          content: [
            {
              type: "text" as const,
              text: "PASS: Portrait 172 x 212 px, face 48 x 48 px and outlined symbol 16 x 16 px.",
            },
            pngBlock(bytes),
            pngBlock(facePng),
            pngBlock(await readFile(small)),
          ],
          details: { ok: true },
        };
      } catch (error) {
        if (signal?.aborted) throw error;
        const message = (error as { stderr?: string }).stderr?.trim();
        if (!message) throw error;
        return failure(message, "Check the native converter and adjust the crop or outline colour.");
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    },
  });
}
