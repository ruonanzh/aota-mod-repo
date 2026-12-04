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
