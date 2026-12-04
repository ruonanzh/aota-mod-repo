import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { renderAtlas } from "../tools/art-grid/atlas.mjs";
import { parseSpriteSheet, renderSprite } from "../tools/art-grid/grid.ts";

const input = [
  "palette amber", ". = transparent", "g = #ffe889",
  "sprite glow 2x1", ".g", "end",
  "palette teal", "g = #31676b",
  "sprite cloak 1x2", "g", ".", "end",
].join("\n");

test("blocks keep their own palettes, transparent cells and non-square canvases", () => {
  const [glow, cloak] = parseSpriteSheet(input).sprites;
  assert.deepEqual([...renderSprite(glow, glow.palette).rgba], [0, 0, 0, 0, 255, 232, 137, 255]);
  assert.deepEqual([...renderSprite(cloak, cloak.palette).rgba], [49, 103, 107, 255, 0, 0, 0, 0]);
});

test("the CLI writes the named PNG and preserves it when a later grid fails", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "aota-grid-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "sample.sprite");
  const output = join(dir, "cloak.png");
  const run = (name) => spawnSync(process.execPath, [join(import.meta.dirname, "../tools/art-grid/render.mjs"), source, name, output], { encoding: "utf8" });
  writeFileSync(source, input);
  const good = run("cloak");
  assert.equal(good.status, 0, good.stderr);
  const png = readFileSync(output);
  assert.equal(png.toString("ascii", 1, 4), "PNG");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [1, 2, 6]);
  const idat = png.indexOf("IDAT");
  const length = png.readUInt32BE(idat - 4);
  assert.deepEqual([...inflateSync(png.subarray(idat + 4, idat + 4 + length))], [0, 49, 103, 107, 255, 0, 0, 0, 0, 0]);
  assert.notEqual(run("unknown").status, 0);
  writeFileSync(source, input.replace(".g\nend", ".x\nend"));
  const bad = run("cloak");
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /undeclared key/);
  assert.deepEqual(readFileSync(output), png);
});

test("atlas placement allows repeated frames and rejects clipped or overlapping regions", () => {
  const grids = parseSpriteSheet(input);
  const a = { source_block: "glow", region: [0, 0, 2, 1] };
  const b = { source_block: "cloak", region: [2, 0, 1, 2] };
  const layout = (frames) => ({ sheet_size: [3, 2], animations: { test: { frames } } });
  const atlas = renderAtlas(grids, layout([a, b, a]));
  assert.deepEqual([...atlas.rgba.subarray(4, 12)], [255, 232, 137, 255, 49, 103, 107, 255]);
  assert.deepEqual([...atlas.rgba.subarray(12)], Array(12).fill(0));
  assert.throws(() => renderAtlas(grids, layout([a, { ...b, region: [1, 0, 1, 2] }])), /Overlapping/);
  assert.throws(() => renderAtlas(grids, layout([{ ...a, region: [2, 0, 2, 1] }])), /does not fit/);
});
