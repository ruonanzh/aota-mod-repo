import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { decodePng, encodePng } from "../.pi/lib/art-png.ts";
import {
  checkBattlePage, loadBattleCatalog, loadBattlePage, processBattlePage, validateBattleCatalog, validateBattleColors,
} from "../.pi/lib/battle-art.ts";

const root = resolve(import.meta.dirname, "..");
const native = (process.platform === "darwin" && process.arch === "arm64") ||
  (process.platform === "win32" && process.arch === "x64") || Boolean(process.env.UNFAKE_BIN);
const palette = ["#e47c32", "#141e28"];
const warm = [228, 124, 50, 255], dark = [20, 30, 40, 255], clear = [0, 0, 0, 0];

function pixel(image, x, y) {
  const offset = 4 * (y * image.width + x);
  return [...image.rgba.subarray(offset, offset + 4)];
}

function rect(image, x, y, width, height, color) {
  const rgba = Buffer.from(color);
  for (let row = y; row < y + height; row++) {
    const offset = 4 * (row * image.width + x);
    image.rgba.fill(rgba, offset, offset + 4 * width);
  }
}

function rawPage(page, factor, missing) {
  const width = page.catalog.layout.sheet[0] * factor;
  const height = page.catalog.layout.sheet[1] * factor;
  const image = { width, height, rgba: Buffer.alloc(width * height * 4) };
  // Distinct lines outside the frame crops expose any fixed-cell crop drift.
  rect(image, 0, 0, width, height, [0, 0, 255, 255]);
  for (const { slot, cell, reference_crop: [x, y, w, h] } of page.slots) {
    const scale = page.template.scale * factor;
    rect(image, x * factor, y * factor, w * factor, h * factor, [230, 25, 205, 255]);
    rect(image, x * factor, y * factor, scale, scale, [228, 124, 50, 127]);
    if (slot !== missing) {
      rect(image, x * factor + cell * scale, y * factor + 2 * scale, scale, scale, [230, 124, 50, 128]);
      rect(image, x * factor + cell * scale, y * factor + 3 * scale, scale, scale, [21, 31, 41, 255]);
    }
  }
  return image;
}

test("the battle catalog imports every recorded template page, clip, and frame entry", async () => {
  const catalog = await loadBattleCatalog(root);
  assert.equal(catalog.steam_build, "27106769");
  const templates = Object.entries(catalog.templates);
  const clips = templates.flatMap(([, template]) => Object.values(template.clips));
  assert.equal(templates.length, 12);
  assert.equal(templates.reduce((count, [, template]) => count + template.pages.length, 0), 67);
  assert.equal(clips.length, 119);
  assert.equal(clips.reduce((count, clip) => count + clip.frames.length, 0), 435);
  assert.deepEqual(catalog.default_by_motion, { melee: "gladiator", bow: "hunter", spellcasting: "sorcerer" });
  for (const [id, template] of templates) {
    for (const [page, file] of template.pages.entries()) {
      const loaded = await loadBattlePage(root, id, page);
      assert.equal(loaded.path, `reference/animation-templates/${file}`);
      assert.equal(loaded.slots.length, template.slots.filter((slot) => slot.page === page).length);
      assert.deepEqual(loaded.png, await readFile(resolve(root, loaded.path)));
    }
  }
  const gladiator = catalog.templates.gladiator;
  assert.deepEqual(gladiator.clips.release_forward.frames.map(({ weight }) => weight), [3, 12, 18, 18, 12]);
  assert.equal(gladiator.clips.release_forward.fps, 60);
  assert.equal(gladiator.release_register_frame, 1);
  assert.deepEqual(gladiator.clips.castcancel_forward.frames, gladiator.clips.caststart_forward.frames);
  assert.equal(catalog.templates.hunter.clips.release_forward.frames.length, 14);
  assert.equal(catalog.templates.sorcerer.clips.release_forward.frames.length, 12);
});

test("battle page selection and manifest integrity reject out-of-range pages, slot references and crops", async () => {
  await assert.rejects(loadBattlePage(root, "constructor", 0), /template/i);
  await assert.rejects(loadBattlePage(root, "gladiator", 4), /page/i);
  await assert.rejects(loadBattlePage(root, "gladiator", -1), /page/i);
  const catalog = await loadBattleCatalog(root);
  const badPath = structuredClone(catalog);
  badPath.templates.gladiator.pages[0] = "../../outside.png";
  assert.throws(() => validateBattleCatalog(badPath), /page/i);
  const missingSlot = structuredClone(catalog);
  missingSlot.templates.gladiator.clips.release_forward.frames[0].slot = 100;
  assert.throws(() => validateBattleCatalog(missingSlot), /slot/i);
  const badCrop = structuredClone(catalog);
  badCrop.templates.gladiator.slots[0].reference_crop[0] = 256;
  assert.throws(() => validateBattleCatalog(badCrop), /crop/i);
});

test("page selection rejects a matching-size reference with missing image data", async (t) => {
  const rootCopy = await mkdtemp(join(tmpdir(), "aota-battle-ref-"));
  t.after(() => rm(rootCopy, { recursive: true, force: true }));
  const original = await loadBattlePage(root, "gladiator", 0);
  const directory = join(rootCopy, "reference", "animation-templates");
  await mkdir(join(directory, "gladiator"), { recursive: true });
  await writeFile(join(directory, "catalog.json"), JSON.stringify(original.catalog));
  await writeFile(join(rootCopy, original.path), original.png.subarray(0, 33));
  await assert.rejects(loadBattlePage(rootCopy, "gladiator", 0), /reference PNG/i);
});

test("battle color key switches away from magenta when the subject palette contains it", () => {
  assert.equal(validateBattleColors(palette).chromaKey, "#ff00ff");
  const colors = validateBattleColors(["#FF00FF", "#C8009B", "#C8009B"]);
  assert.notEqual(colors.chromaKey, "#ff00ff");
  assert.deepEqual(colors.palette, ["#ff00ff", "#c8009b"]);
  assert.throws(() => validateBattleColors(["#c8009b"], "#ff00ff"), /overlap/i);
  assert.throws(() => validateBattleColors([]), /palette/i);
});

test("the 2x gladiator input uses the recorded crops, keeps each sprite's placement, and removes alpha and chroma", { skip: !native }, async () => {
  const page = await loadBattlePage(root, "gladiator", 0);
  const result = await processBattlePage({ page, source: encodePng(rawPage(page, 2)), palette });
  assert.deepEqual(result.mapping.rawSize, [1536, 1024]);
  assert.deepEqual(result.mapping.referenceSize, [768, 512]);
  assert.equal(result.mapping.scale, 6);
  assert.deepEqual(result.mapping.slots[0], { slot: 0, cell: 0, crop: [16, 88, 480, 336] });
  assert.equal(result.check.ok, true, result.check.errors.join("\n"));
  const image = decodePng(result.png);
  assert.deepEqual([image.width, image.height], [240, 112]);
  for (const { cell } of page.slots) {
    const x = (cell % 3) * 80, y = Math.floor(cell / 3) * 56;
    assert.deepEqual(pixel(image, x, y), clear);
    assert.deepEqual(pixel(image, x + cell, y + 2), warm);
    assert.deepEqual(pixel(image, x + cell, y + 3), dark);
    assert.deepEqual(pixel(image, x + cell + 1, y + 3), clear);
  }
  assert.deepEqual(checkBattlePage({ page, png: result.png, palette }), result.check);
});

test("the hunter's final page skips unused cells and reports an empty occupied frame", { skip: !native }, async () => {
  const page = await loadBattlePage(root, "hunter", 4);
  assert.deepEqual(page.slots.map(({ cell }) => cell), [0, 1]);
  const raw = rawPage(page, 1, page.slots[1].slot);
  const result = await processBattlePage({ page, source: encodePng(raw), palette });
  assert.equal(result.check.ok, false);
  assert.match(result.check.errors.join("\n"), /cell 1.*empty/i);
  assert.deepEqual(pixel(decodePng(result.png), 192, 0), clear);

  const edited = decodePng(result.png);
  rect(edited, 192, 0, 1, 1, [255, 0, 17, 129]);
  const check = checkBattlePage({ page, png: encodePng(edited), palette });
  assert.match(check.errors.join("\n"), /unused cell 2/i);
  assert.match(check.errors.join("\n"), /alpha/i);
  assert.match(check.errors.join("\n"), /palette/i);
});

test("a keyed battle page keeps magenta in the sprite when its background uses another color", { skip: !native }, async () => {
  const page = await loadBattlePage(root, "hunter", 4);
  const colors = ["#ff00ff"];
  const chromaKey = "#00ff00";
  const raw = rawPage(page, 1);
  rect(raw, 0, 0, raw.width, raw.height, [10, 250, 10, 255]);
  for (const { reference_crop: [x, y] } of page.slots) rect(raw, x, y, page.template.scale, page.template.scale, [255, 0, 255, 255]);
  const result = await processBattlePage({ page, source: encodePng(raw), palette: colors, chromaKey });
  assert.equal(result.check.ok, true, result.check.errors.join("\n"));
  const image = decodePng(result.png);
  assert.deepEqual(pixel(image, 0, 0), [255, 0, 255, 255]);
  assert.deepEqual(pixel(image, 1, 0), clear);
  assert.deepEqual(pixel(image, 96, 0), [255, 0, 255, 255]);
});

test("battle processing refuses raw dimensions without an exact crop mapping", async () => {
  const page = await loadBattlePage(root, "gladiator", 0);
  for (const [width, height] of [[768, 500], [900, 600]]) {
    const source = encodePng({ width, height, rgba: Buffer.alloc(width * height * 4) });
    await assert.rejects(processBattlePage({ page, source, palette }), /crop/i);
  }
});
