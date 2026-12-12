import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { decodePng, encodePng as encodeGridPng } from "../.pi/lib/art-png.ts";
import {
  STATIC_ART_TYPES, checkStatic, createPaletteSwatch, getStaticSpec, listStaticReferences,
  padComparison, prepareStaticReference, processStatic, selectStaticChromaKey, validateStaticColors,
} from "../.pi/lib/static-art.ts";

const root = resolve(import.meta.dirname, "..");
const native = (process.platform === "darwin" && process.arch === "arm64") ||
  (process.platform === "win32" && process.arch === "x64") || Boolean(process.env.UNFAKE_BIN);
const dark = [20, 30, 40, 255], orange = [228, 124, 50, 255], clear = [0, 0, 0, 0];
const black = [0, 0, 0, 255];

function image(width, height, pixel) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) rgba.set(pixel(x, y), 4 * (y * width + x));
  }
  return { width, height, rgba };
}

function at(img, x, y) {
  const index = 4 * (y * img.width + x);
  return [...img.rgba.subarray(index, index + 4)];
}

function fixturePng({ width, depth, type, rows, palette, transparency }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows.length, 4);
  header.set([depth, type], 8);
  const chunk = (name, bytes) => {
    const data = Buffer.concat([Buffer.from(name), Buffer.from(bytes)]);
    const length = Buffer.alloc(4);
    const crc = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    crc.writeUInt32BE(crc32(data));
    return Buffer.concat([length, data, crc]);
  };
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    ...(palette ? [chunk("PLTE", palette)] : []), chunk("tRNS", transparency),
    chunk("IDAT", deflateSync(Buffer.from(rows.flatMap((row) => [0, ...row])))), chunk("IEND", []),
  ]);
}

test("player PNG decoding keeps indexed transparency at every supported packing and RGB color keys", () => {
  for (const depth of [1, 2, 4, 8]) {
    const stride = Math.ceil(9 * depth / 8);
    const packed = Array(stride).fill(0);
    for (const x of [1, 4, 8]) packed[Math.floor(x * depth / 8)] |= 1 << (8 - depth - (x * depth % 8));
    const png = fixturePng({ width: 9, depth, type: 3, rows: [packed, packed], palette: [...dark.slice(0, 3), ...orange.slice(0, 3)], transparency: [160] });
    const decoded = decodePng(png);
    assert.deepEqual(at(decoded, 0, 0), [20, 30, 40, 160]);
    assert.deepEqual(at(decoded, 1, 0), orange);
    assert.deepEqual(at(decoded, 7, 1), [20, 30, 40, 160]);
    assert.deepEqual(at(decoded, 8, 1), orange);
  }
  const rgb = fixturePng({ width: 2, depth: 8, type: 2, rows: [[20, 30, 40, 228, 124, 50]], transparency: [0, 20, 0, 30, 0, 40] });
  assert.deepEqual(at(decodePng(rgb), 0, 0), [20, 30, 40, 0]);
  assert.deepEqual(at(decodePng(rgb), 1, 0), orange);
});

test("each implemented static slot exposes the original samples with their actual binding dimensions", async () => {
  assert.deepEqual([...STATIC_ART_TYPES].sort(), [
    "champion_face", "champion_move", "champion_portrait", "champion_symbol", "scroll", "upgrade",
    "zodiac_move", "zodiac_portrait", "zodiac_symbol",
  ]);
  const refsByType = await Promise.all(STATIC_ART_TYPES.map(async (type) => {
    const refs = await listStaticReferences(root, type);
    assert(refs.length > 0, type);
    assert.equal(new Set(refs.map(({ id }) => id)).size, refs.length, type);
    for (const ref of refs) {
      const { width, height } = decodePng(await readFile(resolve(root, ref.path)));
      assert.deepEqual(ref.size, [width, height], ref.path);
      assert.match(ref.resource, /^res:\/\//);
    }
    return [type, refs];
  }));
  const refs = Object.fromEntries(refsByType);
  assert.deepEqual(refs.upgrade.find(({ id }) => id === "CHIVALRY").size, [24, 24]);
  assert.equal(getStaticSpec("champion_face").needsStyleReference, false);
  assert.equal(getStaticSpec("champion_symbol").needsStyleReference, false);
  assert.equal(getStaticSpec("upgrade").needsStyleReference, true);
  assert.deepEqual(getStaticSpec("zodiac_portrait", [96, 100]).size, [96, 100]);
  assert.throws(() => getStaticSpec("upgrade", [16, 16]), /24.*24/);
});

test("original upgrades are opaque in all three families and original Scrolls have clear corners", async () => {
  const upgrades = await listStaticReferences(root, "upgrade");
  assert.deepEqual([...new Set(upgrades.map(({ path }) => path.split("/")[2]))].sort(), ["upgrade-leader", "upgrade-pair", "upgrade-solo"]);
  for (const { path } of upgrades) {
    const check = checkStatic(await readFile(resolve(root, path)), { type: "upgrade" });
    assert.equal(check.ok, true, path);
    assert.deepEqual(check.alpha, { opaque: 576, transparent: 0, partial: 0, transparentCorners: 0 }, path);
  }
  const scrolls = await listStaticReferences(root, "scroll");
  const originalClipping = { SPELL_CALM: 1, SPELL_AEGIS: 8 };
  for (const { id, path } of scrolls) {
    const check = checkStatic(await readFile(resolve(root, path)), { type: "scroll" });
    const expected = originalClipping[id] ?? 0;
    assert.equal(check.clippedPixels, expected, path);
    assert.equal(check.ok, true, path);
    assert.deepEqual(check.errors, [], path);
    assert.equal(check.alpha.transparentCorners, 4, path);
    assert.equal(check.alpha.partial, 0, path);
  }
  const smokescreen = await readFile(resolve(root, scrolls.find(({ id }) => id === "SPELL_SMOKESCREEN").path));
  assert(!checkStatic(smokescreen, { type: "scroll" }).colors.includes("#000000"));
});

test("the game reference has centered integer pixels and the separate swatch uses only supplied colors", () => {
  const sample = image(24, 24, (x, y) => x === 0 && y === 0 ? dark : orange);
  const prepared = prepareStaticReference(encodeGridPng(sample), [1024, 1024]);
  assert.deepEqual(prepared.geometry, { canvas: [1024, 1024], size: [24, 24], crop: [8, 8, 1008, 1008], scale: 42 });
  const ref = decodePng(prepared.png);
  assert.deepEqual(at(ref, 7, 8), clear);
  assert.deepEqual(at(ref, 8, 8), dark);
  assert.deepEqual(at(ref, 49, 49), dark);
  assert.deepEqual(at(ref, 50, 49), orange);
  assert.deepEqual(at(ref, 1016, 1015), clear);
  const swatch = decodePng(createPaletteSwatch(["#34ABCD", "#123456"]));
  assert(swatch.width >= 32 && swatch.height >= 32);
  const colors = new Set();
  for (let i = 0; i < swatch.rgba.length; i += 4) colors.add(swatch.rgba.toString("hex", i, i + 4));
  assert.deepEqual(colors, new Set(["34abcdff", "123456ff"]));
  const zoom = decodePng(padComparison(encodeGridPng(sample), undefined, 2));
  assert.deepEqual([zoom.width, zoom.height, at(zoom, 1, 1), at(zoom, 2, 1)], [48, 48, dark, orange]);
});

test("checks distinguish hard dimensions, palette, alpha and the champion symbol stroke", () => {
  const opaque = encodeGridPng(image(24, 24, () => orange));
  const alpha = encodeGridPng(image(24, 24, (x, y) => x === 0 && y === 0 ? clear : orange));
  assert.equal(checkStatic(opaque, { type: "upgrade", palette: ["#e47c32"] }).ok, true);
  assert.match(checkStatic(alpha, { type: "upgrade" }).errors.join(" "), /opaque/i);
  assert.match(checkStatic(opaque, { type: "upgrade", palette: ["#141e28"] }).errors.join(" "), /palette/i);
  assert.match(checkStatic(opaque, { type: "scroll" }).errors.join(" "), /48.*48/);
  assert.equal(checkStatic(encodeGridPng(image(48, 48, () => orange)), { type: "champion_face" }).ok, true);
  const translucent = encodeGridPng(image(172, 212, (x) => x > 50 ? [228, 124, 50, 160] : clear));
  assert.equal(checkStatic(translucent, { type: "champion_portrait" }).ok, true);
  const subject = (x, y) => (x === 0 && y === 8) || (x === 8 && y === 8) ? orange : clear;
  const plainSymbol = encodeGridPng(image(16, 16, subject));
  assert.match(checkStatic(plainSymbol, { type: "champion_symbol" }).errors.join(" "), /outline/i);
});

test("Zodiac portrait check rejects art with only partial alpha and accepts mixed alpha", () => {
  const type = "zodiac_portrait";
  const portrait = subject => encodeGridPng(image(100, 128, (x, y) =>
    x >= 2 && x < 98 && y >= 2 && y < 126 ? subject(x) : clear));
  const translucent = checkStatic(portrait(() => [228, 124, 50, 160]), { type });
  assert.equal(translucent.ok, false);
  assert.match(translucent.errors.join(" "), /no fully opaque pixels/);
  const mixed = checkStatic(portrait(x => x === 2 ? [228, 124, 50, 160] : orange), { type });
  assert.equal(mixed.ok, true);
  assert(mixed.alpha.partial > 0);
});

test("same-size champion and zodiac symbols get their own outline and repeat byte-for-byte", async () => {
  const subject = (x, y) => (x === 0 && y === 8) || (x === 8 && y === 8) ? orange : clear;
  const source = encodeGridPng(image(16, 16, subject));
  const options = { type: "champion_symbol", palette: ["#e47c32"] };
  const output = await processStatic({ ...options, source });
  assert.equal(output.check.ok, true, output.check.errors.join(" "));
  const result = decodePng(output.png);
  assert.deepEqual(at(result, 7, 7), black);
  assert.deepEqual(at(result, 8, 8), orange);
  assert.deepEqual(at(result, 0, 8), black);
  assert.deepEqual(at(result, 10, 10), clear);
  assert.deepEqual((await processStatic({ ...options, source: output.png })).png, output.png);
  const zodiac = await processStatic({ type: "zodiac_symbol", source, palette: ["#e47c32", "#141e28"], outline: "#141E28" });
  assert.equal(zodiac.check.ok, true);
  assert.deepEqual(at(decodePng(zodiac.png), 7, 7), dark);
  assert.deepEqual((await processStatic({ type: "zodiac_symbol", source: zodiac.png, palette: ["#e47c32", "#141e28"], outline: "#141e28" })).png, zodiac.png);
});

test("the Zodiac symbol fits the whole silhouette or a chosen feature while keeping its 48px source workflow", { skip: !native }, async () => {
  const source = encodeGridPng(image(112, 56, (x, y) => {
    if (x >= 8 && x < 48 && y >= 8 && y < 48) return orange;
    if (x >= 72 && x < 104 && y >= 16 && y < 40) return dark;
    return clear;
  }));
  const options = { type: "zodiac_symbol", palette: ["#e47c32", "#141e28"], source };
  const fitted = await processStatic(options);
  assert.equal(fitted.check.ok, true, fitted.check.errors.join(" "));
  assert.deepEqual(fitted.mapping.crop, [0, 0, 112, 56]);
  assert.deepEqual(fitted.check.bounds, [1, 4, 14, 7]);
  const bitmap = decodePng(fitted.png);
  assert.deepEqual(at(bitmap, 4, 7), orange);
  assert.deepEqual(at(bitmap, 12, 7), dark);
  assert.deepEqual(at(bitmap, 4, 4), black);
  assert.deepEqual(at(bitmap, 4, 3), clear);

  const feature = await processStatic({ ...options, crop: [68, 12, 42, 32] });
  assert.equal(feature.check.ok, true, feature.check.errors.join(" "));
  assert.deepEqual(feature.mapping.crop, [68, 12, 42, 32]);
  assert.deepEqual(feature.check.colors, ["#000000", "#141e28"]);

  const exactSource = encodeGridPng(image(48, 48, (x, y) => (x >= 12 && x < 36 && y >= 12 && y < 36) ? orange : clear));
  const exact = await processStatic({ ...options, source: exactSource, crop: [0, 0, 48, 48] });
  assert.equal(exact.check.ok, true, exact.check.errors.join(" "));
  assert.deepEqual(exact.mapping, { crop: [0, 0, 48, 48], scale: 3 });
  assert.deepEqual(exact.check.bounds, [3, 3, 10, 10]);
  assert.deepEqual((await processStatic({ ...options, source: exactSource })).png, exact.png);
  assert.deepEqual((await processStatic({ ...options, source: exact.png })).png, exact.png);
});

test("a Scroll can add and check a palette-colored outline without filling clear corners", async () => {
  const source = encodeGridPng(image(48, 48, (x, y) => (x === 1 && y === 1) || (x === 24 && y === 24) ? orange : clear));
  const options = { type: "scroll", palette: ["#e47c32", "#141e28"], outline: "#141e28" };
  assert.match(checkStatic(source, options).errors.join(" "), /outline/i);
  const output = await processStatic({ ...options, source });
  assert.equal(output.check.clippedPixels, 8);
  assert.equal(output.check.ok, true);
  assert.equal(output.check.alpha.transparentCorners, 4);
  assert.deepEqual(output.check.colors, ["#141e28", "#e47c32"]);
  const result = decodePng(output.png);
  assert.deepEqual(at(result, 0, 0), clear);
  assert.deepEqual(at(result, 0, 1), dark);
  assert.deepEqual(at(result, 1, 1), orange);
  assert.deepEqual(at(result, 23, 23), dark);
  assert.deepEqual((await processStatic({ ...options, source: output.png })).png, output.png);
  assert.throws(() => validateStaticColors({ ...options, outline: "#ffffff" }), /supplied palette/);
});

test("a Scroll check rejects partial alpha even with four clear corners", () => {
  const source = encodeGridPng(image(48, 48, (x, y) => x === 24 && y === 24 ? [228, 124, 50, 170] : clear));
  const check = checkStatic(source, { type: "scroll" });
  assert.equal(check.ok, false);
  assert.match(check.errors.join(" "), /binary/);
  assert.equal(check.alpha.transparentCorners, 4);
});

test("native unfake reverses integer preparation, reports sub-cell details and safely remaps raw geometry", { skip: !native }, async () => {
  const sample = image(24, 24, (x) => x < 12 ? dark : orange);
  const prepared = prepareStaticReference(encodeGridPng(sample), [104, 104]);
  const palette = ["#141e28", "#e47c32"];
  const clean = await processStatic({ type: "upgrade", source: prepared.png, palette, geometry: prepared.geometry });
  assert.equal(clean.check.ok, true, clean.check.errors.join(" "));
  assert.equal(clean.rawReference.mixedCells, 0);
  assert.deepEqual(decodePng(clean.png).rgba, sample.rgba);

  const larger = prepareStaticReference(encodeGridPng(sample), [208, 208]);
  const edited = decodePng(larger.png);
  edited.rgba.set(orange, 4 * (8 * edited.width + 8));
  const remapped = await processStatic({ type: "upgrade", source: encodeGridPng(edited), palette, geometry: prepared.geometry });
  assert.deepEqual(remapped.rawReference.actualSize, [208, 208]);
  assert.equal(remapped.rawReference.matchesReferenceCanvas, false);
  assert.equal(remapped.rawReference.mixedCells, 1);
  assert.deepEqual(remapped.mapping, { crop: [8, 8, 192, 192], scale: 8 });
  assert.deepEqual(decodePng(remapped.png).rgba, sample.rgba);
  const badMapping = encodeGridPng(image(208, 104, () => orange));
  await assert.rejects(processStatic({ type: "upgrade", source: badMapping, palette, geometry: prepared.geometry }), /crop/i);
});

test("offline processing accepts an explicit face crop and removes a color key before palette matching", { skip: !native }, async () => {
  const magenta = [255, 0, 255, 255];
  const source = encodeGridPng(image(120, 120, (x, y) => x >= 24 && x < 100 && y >= 26 && y < 105 ? orange : magenta));
  const { png, check } = await processStatic({ type: "scroll", source, crop: [12, 12, 96, 96], palette: ["#e47c32"], chromaKey: "#ff00ff" });
  assert.equal(check.clippedPixels, 546);
  assert.equal(check.ok, true);
  const result = decodePng(png);
  assert.deepEqual(at(result, 0, 0), clear);
  assert.deepEqual(at(result, 20, 20), orange);
  const face = await processStatic({ type: "champion_face", source, crop: [24, 26, 48, 48] });
  assert.equal(face.check.ok, true);
  assert.deepEqual(decodePng(face.png).rgba, image(48, 48, () => orange).rgba);
});

test("a proportional raw canvas may have fractional cells even when its crop lands on whole pixels", { skip: !native }, async () => {
  const design = (x, y) => x < 4 || x > 43 || y < 4 || y > 43 ? clear : (x + y) % 2 ? dark : orange;
  const sample = image(48, 48, design);
  const { geometry } = prepareStaticReference(encodeGridPng(sample), [104, 104]);
  const rendered = image(130, 130, (x, y) => {
    if (x < 5 || y < 5 || x >= 125 || y >= 125) return clear;
    return design(Math.floor((x - 5 + 0.5) / 2.5), Math.floor((y - 5 + 0.5) / 2.5));
  });
  const result = await processStatic({ type: "zodiac_move", source: encodeGridPng(rendered), geometry, palette: ["#141e28", "#e47c32"] });
  assert.deepEqual(result.mapping, { crop: [5, 5, 120, 120], scale: 2.5 });
  assert.equal(result.rawReference.mixedCells, 0);
  assert.equal(result.check.ok, true);
  // This intentionally oversized checkerboard now triggers the approved frame fallback.
  const expected = image(48, 48, (x, y) => (x - 23.5) ** 2 + (y - 23.5) ** 2 <= 18.5 ** 2 ? design(x, y) : clear);
  assert.equal(result.trimmedBasePixels, 0);
  assert.equal(result.hardTrimmedPixels, 540);
  assert.deepEqual(decodePng(result.png).rgba, expected.rgba);
});

test("processed icons drop low alpha and the tested magenta fringe while upgrades stay opaque", { skip: !native }, async () => {
  const raw = encodeGridPng(image(96, 96, (x, y) => {
    if (x < 20 || y < 20) return [178, 64, 167, 255];
    if (x > 78 || y > 78) return [228, 124, 50, 127];
    return [228, 124, 50, 128];
  }));
  const icon = await processStatic({ type: "zodiac_move", source: raw, palette: ["#e47c32"], chromaKey: "#ff00ff" });
  assert.equal(icon.check.ok, true, icon.check.errors.join(" "));
  assert.deepEqual(at(decodePng(icon.png), 0, 0), clear);
  assert.deepEqual(at(decodePng(icon.png), 47, 47), clear);
  assert.deepEqual(at(decodePng(icon.png), 24, 24), orange);
  const upgrade = await processStatic({ type: "upgrade", source: raw, palette: ["#141e28", "#e47c32"], chromaKey: "#ff00ff" });
  assert.equal(upgrade.check.ok, true, upgrade.check.errors.join(" "));
  assert.equal(upgrade.check.alpha.opaque, 576);
  assert.deepEqual(at(decodePng(upgrade.png), 0, 0), dark);
  const readyPortrait = encodeGridPng(image(172, 212, (x) => x < 70 ? clear : [228, 124, 50, 128]));
  const portrait = await processStatic({ type: "champion_portrait", source: readyPortrait, palette: ["#e47c32"] });
  assert.equal(portrait.check.ok, true);
  assert.deepEqual(portrait.png, readyPortrait);
});

test("editing the body palette of a complete champion symbol preserves the implicit black outline", { skip: !native }, async () => {
  const source = encodeGridPng(image(16, 16, (x, y) => x === 8 && y === 8 ? orange : clear));
  const first = await processStatic({ type: "champion_symbol", source, palette: ["#e47c32"] });
  const changed = await processStatic({ type: "champion_symbol", source: first.png, palette: ["#141e28"] });
  assert.equal(changed.check.ok, true, changed.check.errors.join(" "));
  const design = decodePng(changed.png);
  assert.deepEqual(at(design, 8, 8), dark);
  assert.deepEqual(at(design, 7, 7), black);
  assert.deepEqual(at(design, 6, 6), clear);
});

test("paid request preflight detects overlapping magenta or outline colors", () => {
  const type = "zodiac_symbol";
  const palette = ["#b240a7", "#141e28"];
  assert.throws(() => validateStaticColors({ type, palette, chromaKey: "#ff00ff" }), /overlaps/);
  assert.throws(() => validateStaticColors({ type, palette, outline: "#ffffff" }), /supplied palette/);
  assert.equal(selectStaticChromaKey(["#141e28"]), "#ff00ff");
  const key = selectStaticChromaKey(palette);
  assert.notEqual(key, "#ff00ff");
  assert.equal(validateStaticColors({ type, palette, chromaKey: key }).chromaKey, key);
});

test("checking a raw high-color PNG reports exact counts without returning every color", () => {
  const raw = encodeGridPng(image(128, 128, (x, y) => [x, y, 10, 255]));
  const report = checkStatic(raw, { type: "upgrade", palette: ["#00000a"] });
  assert.equal(report.ok, false);
  assert.equal(report.colorCount, 128 * 128);
  assert.equal(report.paletteMismatches, 128 * 128 - 1);
  assert(report.colors.length <= 64);
});

test("Scroll clip counts distinguish adjacent pixels on opposite sides of the game mask", () => {
  for (const x of [3, 2, 3]) {
    const source = encodeGridPng(image(48, 48, (px, y) => px === x && y === 24 ? orange : clear));
    const check = checkStatic(source, { type: "scroll" });
    assert.equal(check.clippedPixels, x === 3 ? 0 : 1);
    assert.equal(check.ok, true);
  }
  const invalidSize = encodeGridPng(image(24, 24, () => orange));
  assert.equal(checkStatic(invalidSize, { type: "scroll" }).clippedPixels, undefined);
});

test("Zodiac Move validation measures the normal button mask without clipping the delivered art", async () => {
  assert.equal(getStaticSpec("zodiac_move").background, "transparent");
  const { rgba } = image(48, 48, (x, y) => y === 24 && (x === 5 || x === 6) ? orange : clear);
  const source = encodeGridPng({ width: 48, height: 48, rgba });
  const report = await processStatic({ type: "zodiac_move", source, palette: ["#e47c32"] });
  assert.equal(report.check.ok, true);
  assert.equal(report.check.clippedPixels, 1);
  assert.deepEqual(report.png, source);
  assert.equal(checkStatic(encodeGridPng(image(47, 48, () => clear)), { type: "zodiac_move" }).clippedPixels, undefined);
  rgba[4 * (24 * 48 + 6) + 3] = 127;
  rgba.set(orange);
  const invalid = checkStatic(encodeGridPng({ width: 48, height: 48, rgba }), { type: "zodiac_move" });
  assert.match(invalid.errors.join(" "), /corners transparent/);
  assert.match(invalid.errors.join(" "), /alpha must be binary/);
  const counts = { SKILL_HEAVENS_SPEAR: 142, SKILL_CLUSTER_BOMB: 127, SKILL_EARTHSHAKER: 119 };
  for (const { id, path } of await listStaticReferences(root, "zodiac_move")) {
    const original = await readFile(resolve(root, path));
    const check = checkStatic(original, { type: "zodiac_move" });
    assert.equal(check.clippedPixels, counts[id], id);
    assert.equal(check.ok, true, check.errors.join(" "));
    const processed = await processStatic({ source: original, type: "zodiac_move" });
    assert.equal(processed.trimmedBasePixels, 0, id);
    assert.deepEqual(decodePng(processed.png).rgba, decodePng(original).rgba, id);
  }

  const ambiguous = [
    image(48, 48, (x, y) => x >= 2 && x <= 45 && y >= 2 && y <= 45 ? orange : clear),
    image(48, 48, (x, y) => (x - 23.5) ** 2 + (y - 23.5) ** 2 <= 23 ** 2 ? orange : clear),
  ];
  for (const icon of ambiguous) {
    const unchanged = await processStatic({ source: encodeGridPng(icon), type: "zodiac_move" });
    assert.equal(unchanged.trimmedBasePixels, 0, "an ambiguous shape should not pass as a flat base");
    assert(unchanged.hardTrimmedPixels > 0, "the frame is too obscured to deliver this shape without the fallback");
    assert.equal(unchanged.check.highlightCoveredPixels, 0);
    assert.equal(decodePng(unchanged.png).rgba.readUInt32BE(4 * (24 * 48 + 24)),
      icon.rgba.readUInt32BE(4 * (24 * 48 + 24)));
  }
});

test("Scroll and Upgrade examples separate the player's subject from their own fixed prompt", async () => {
  const detail = "Use a few large shapes, broad shadows and sparse highlights.";
  for (const [skill, reference] of [["2d-champion-scroll", "SPELL_GUARD"], ["2d-champion-scroll", "SPELL_SACRIFICE_1"], ["2d-champion-icon", "CHIVALRY"]]) {
    const text = await readFile(resolve(root, ".pi/skills", skill, "SKILL.md"), "utf8");
    const doc = text.replaceAll("\r\n", "\n");
    const call = [...doc.matchAll(/```json\n([\s\S]*?)\n```/g)].map(m => JSON.parse(m[1])).find(c => c.reference === reference && c.action === "generate");
    assert.ok(call, `Missing generate example for ${reference} in ${skill}`);
    const [subject, fixed] = call.prompt.split("\n\n");
    const section = doc.split("**Subject prompt.").slice(1).find(part => part.includes(subject));
    assert(section);
    assert(section.indexOf("Example subject") >= 0 && section.indexOf("Example subject") < section.indexOf(subject));
    assert(section.indexOf("Example call for") > section.indexOf(subject));
    assert(section.indexOf("Example call for") < section.indexOf('```json'));
    assert(doc.includes("Before delivery, check the final icon and card against the player's requested"));
    assert(doc.includes("```text\n" + fixed + "\n```"));
    assert.equal(call.playerRef, undefined);
    assert.equal(fixed.split(detail).length, 2);
    assert(!subject.includes(detail));
    assert.equal(fixed.includes("image 3"), reference === "SPELL_GUARD");
    assert.equal(fixed.includes("palette"), reference !== "SPELL_SACRIFICE_1");
    assert.equal(call.palette === undefined, reference === "SPELL_SACRIFICE_1");
  }
});
