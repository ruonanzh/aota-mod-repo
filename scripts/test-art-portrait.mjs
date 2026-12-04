import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { decodePng } from "../.pi/lib/art-png.ts";
import { encodeGridPng } from "../tools/art-grid/grid.ts";

const hostSupported = (process.platform === "darwin" && process.arch === "arm64") || (process.platform === "win32" && process.arch === "x64");
test("native portrait conversion preserves the approved palette, canvas and transparency", { skip: !hostSupported }, (t) => {
  const work = mkdtempSync(join(tmpdir(), "aota-unfake-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const source = join(work, "source.png"), palette = join(work, "palette.txt"), target = join(work, "portrait.png");
  const convert = (from, to) => spawnSync(process.execPath, [resolve(import.meta.dirname, "../tools/art-portrait/convert.mjs"), from, palette, to], { encoding: "utf8" });
  const w = 344, h = 424;
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 64; y < 320; y++) for (let x = 64; x < 256; x++) {
    rgba.set([221, 148, 77, 255], (y * w + x) * 4);
  }
  writeFileSync(source, encodeGridPng({ width: w, height: h, rgba }));
  writeFileSync(palette, "#172333\n#e0904e\n");
  const result = convert(source, target);
  assert.equal(result.status, 0, result.stderr);
  const first = readFileSync(target);
  const img = decodePng(first);
  assert.deepEqual([img.width, img.height], [172, 212]);
  assert.equal(img.rgba[3], 0);
  assert.deepEqual([...img.rgba.subarray(4*(80*172+70), 4*(80*172+70)+4)], [224,144,78,255]);
  assert.notEqual(convert(source, target).status, 0);
  assert.deepEqual(readFileSync(target), first);
  const sameSize = join(work, "same-size.png");
  assert.equal(convert(target, sameSize).status, 0);
  assert.deepEqual(decodePng(readFileSync(sameSize)).rgba, img.rgba);
  writeFileSync(source, encodeGridPng({ width: 4, height: 4, rgba: Buffer.alloc(64) }));
  assert.match(convert(source, target).stderr, /172:212/);
  writeFileSync(source, encodeGridPng({width: 172, height: 212, rgba: Buffer.alloc(172*212*4, 255)}));
  assert.match(convert(source, join(work,"opaque.png")).stderr, /transparent background/);
});

test("the face crop produces a 16px symbol with one complete eight-neighbour ring", { skip: !hostSupported }, (t) => {
  const work = mkdtempSync(join(tmpdir(), "aota-symbol-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const face = join(work, "face.png"), palette = join(work, "palette.txt"), out = join(work, "small.png");
  const rgba = Buffer.alloc(48 * 48 * 4);
  for (let y=15; y<24; y++) for (let x=15; x<24; x++) rgba.set([240,184,82,255], 4*(y*48+x));
  writeFileSync(face, encodeGridPng({width:48, height:48, rgba}));
  writeFileSync(palette, "#111412\n#f0b852\n");
  const run = () => spawnSync(process.execPath, [resolve(import.meta.dirname, "../tools/art-portrait/make-symbol.mjs"), face, palette, "#111412", out], {encoding:"utf8"});
  const success = run(); assert.equal(success.status, 0, success.stderr);
  const bytes = readFileSync(out), img = decodePng(bytes);
  assert.deepEqual([img.width,img.height],[16,16]);
  const at = (x,y) => [...img.rgba.subarray((16*y+x)*4,(16*y+x)*4+4)];
  assert.deepEqual(at(5,5), [240,184,82,255]);
  assert.deepEqual(at(4,5), [17,20,18,255]);
  assert.deepEqual(at(4,4), [17,20,18,255]);
  assert.deepEqual(at(3,3), [0,0,0,0]);
  assert.match(success.stdout, /16 outline pixels added, 0 canvas-edge pixels recoloured/);
  assert.notEqual(run().status, 0);assert.deepEqual(readFileSync(out), bytes);
});

test("Zodiac symbols close diagonal gaps and canvas edges without thickening an existing outline", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "aota-zodiac-outline-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "symbols.sprite");
  const palette = join(dir, "palette.txt");
  writeFileSync(palette, "#111412\n#f0b852\n");
  const rows = Array.from({ length: 16 }, () => Array(16).fill("."));
  for (const [x, y] of [[0, 0], [15, 0], [0, 15], [15, 15], [0, 8], [15, 8], [8, 0], [8, 15], [8, 8]]) rows[y][x] = "g";
  rows[8][9] = "k"; // Existing ink needs no second ring.
  function render(sourceRows, output) {
    writeFileSync(file, ["palette amber", "  k = #111412", "  g = #f0b852", "sprite moth 16x16", ...sourceRows.map((r) => "  " + r.join("")), "end"].join("\n"));
    const run = spawnSync(process.execPath, [resolve(import.meta.dirname, "../tools/art-portrait/make-symbol.mjs"), "--zodiac", file, "moth", palette, "#111412", output], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return decodePng(readFileSync(output));
  }
  const symbol = render(rows, join(dir, "first.png"));
  const after = rows.map((r, y) => r.map((_, x) => {
    const offset = (y * 16 + x) * 4;
    if (!symbol.rgba[offset + 3]) return ".";
    return symbol.rgba[offset] === 17 ? "k" : "g";
  }));
  for (let i = 0; i < 16; i++) {
    assert(![after[0][i], after[15][i], after[i][0], after[i][15]].includes("g"));
  }
  assert.equal(after[8][8], "g");
  assert.equal(after[7][7], "k"); // Diagonal joins are covered.
  assert.equal(after[8][10], "."); // No growth beyond the existing ink.
  assert.equal(after[0][4], "."); // No unrelated square frame.
  assert.deepEqual(render(after, join(dir, "again.png")).rgba, symbol.rgba);
});
