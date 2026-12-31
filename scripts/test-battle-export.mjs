import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { decodePng, encodePng } from "../.pi/lib/art-png.ts";
import { loadBattlePage, markBattleReleaseFrame } from "../.pi/lib/battle-art.ts";
import { exportBattle, exportChampionBattle, requiredBattlePages } from "../.pi/lib/battle-export.ts";
import { cropPixels } from "../.pi/lib/static-art.ts";

const catalog = JSON.parse(readFileSync(new URL("../reference/animation-templates/catalog.json", import.meta.url), "utf8"));

function processedPage(templateId, page, sourceCatalog = catalog) {
  const template = sourceCatalog.templates[templateId];
  const [w, h] = template.frame_size;
  const { columns, rows } = sourceCatalog.layout;
  const width = w * columns;
  const height = h * rows;
  const rgba = Buffer.alloc(width * height * 4);
  template.slots.forEach(({ page: slotPage, cell }, slot) => {
    if (slotPage !== page) return;
    const x = (cell % columns) * w + 1;
    const y = Math.floor(cell / columns) * h + 2;
    rgba.set([slot + 1, page, cell, 255], (y * width + x) * 4);
  });
  return encodePng({ width, height, rgba });
}

function exportTemplate(templateId, clips, previewClip) {
  const required = requiredBattlePages(catalog, templateId, clips);
  const pages = new Map(required.map((page) => [page, processedPage(templateId, page)]));
  return exportBattle({ catalog, templateId, pages, clips, previewClip });
}

function readAnimation(png) {
  const chunks = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    chunks.push([png.toString("ascii", at + 4, at + 8), png.subarray(at + 8, at + 8 + length)]);
    at += length + 12;
  }
  const control = chunks.find(([type]) => type === "acTL")?.[1];
  const frames = [];
  const sequence = [];
  for (const [type, body] of chunks) {
    if (type === "fcTL") {
      sequence.push(body.readUInt32BE(0));
      frames.push({ delay: body.readUInt16BE(20) / body.readUInt16BE(22), pixels: [] });
      assert.equal(body[25], 0, "transparent frames replace the previous one");
    } else if (type === "IDAT") {
      frames.at(-1).pixels.push(body);
    } else if (type === "fdAT") {
      sequence.push(body.readUInt32BE(0));
      frames.at(-1).pixels.push(body.subarray(4));
    }
  }
  assert.equal(control.readUInt32BE(0), frames.length);
  assert.deepEqual(sequence, sequence.map((_, i) => i));
  return { plays: control.readUInt32BE(4), frames };
}

function verifyAtlas(templateId, result) {
  const template = catalog.templates[templateId];
  const image = decodePng(result.atlas);
  const [, , w, h] = Object.values(result.manifest.slots)[0].region;
  assert.deepEqual([w, h], template.frame_size);
  assert.deepEqual([image.width, image.height], result.manifest.atlas_size);
  const used = new Set(Object.values(result.manifest.clips).flatMap((clip) => clip.frames.map(({ slot }) => String(slot))));
  assert.deepEqual(new Set(Object.keys(result.manifest.slots)), used);
  for (const [slot, metadata] of Object.entries(result.manifest.slots)) {
    const [x, y, width, height] = metadata.region;
    const src = template.slots[slot];
    assert.deepEqual([metadata.page, metadata.cell, metadata.source_region], [src.page, src.cell, src.source_region]);
    assert.deepEqual([width, height], template.frame_size);
    assert.deepEqual([...image.rgba.subarray(((y + 2) * image.width + x + 1) * 4, ((y + 2) * image.width + x + 2) * 4)],
      [Number(slot) + 1, src.page, src.cell, 255]);
    assert.equal(image.rgba[(y * image.width + x) * 4 + 3], 0);
  }
}

function verifyPreview(templateId, result) {
  const template = catalog.templates[templateId];
  const clip = template.clips[result.previewClip];
  const animation = readAnimation(result.preview);
  assert.equal(animation.plays, clip.loop ? 0 : 1);
  assert.deepEqual(animation.frames.map(({ delay }) => delay), clip.frames.map(({ weight }) => weight / clip.fps));
  const [w, h] = template.frame_size;
  assert.deepEqual([decodePng(result.preview).width, decodePng(result.preview).height], [w, h]);
  for (const [index, { slot }] of clip.frames.entries()) {
    const { page, cell } = template.slots[slot];
    const scanlines = inflateSync(Buffer.concat(animation.frames[index].pixels));
    assert.deepEqual([...scanlines.subarray(2 * (4 * w + 1) + 5, 2 * (4 * w + 1) + 9)], [slot + 1, page, cell, 255]);
  }
}

test("a release-only Gladiator export needs only page zero and replays the original five delays", () => {
  const templateId = "gladiator";
  const clips = ["release_forward"];
  assert.deepEqual(requiredBattlePages(catalog, templateId, clips), [0]);
  const result = exportTemplate(templateId, clips);
  assert.equal(result.previewClip, "release_forward");
  assert.deepEqual(Object.keys(result.manifest.clips), clips);
  assert.deepEqual(result.manifest.fallback_clips, Object.keys(catalog.templates.gladiator.clips).filter((clip) => !clips.includes(clip)));
  assert.deepEqual(result.manifest.sprite_offset, [2, -10]);
  assert.deepEqual(result.manifest.ground_origin, [38, 38]);
  assert.equal(result.manifest.release_register_frame, 1);
  assert.equal(result.manifest.facing, "FORWARD_LEFT");
  assert.equal(result.manifest.is_single_sided, true);
  assert.deepEqual(result.manifest.pages, [0]);
  verifyAtlas(templateId, result);
  verifyPreview(templateId, result);
});

test("every original template round-trips its full clip inventory, and repeated entries keep slot identity", () => {
  let clips = 0;
  let frames = 0;
  let repeats = 0;
  for (const [id, template] of Object.entries(catalog.templates)) {
    assert.deepEqual(requiredBattlePages(catalog, id), template.pages.map((_, i) => i));
    const result = exportTemplate(id);
    assert.deepEqual(result.manifest.clips, template.clips);
    assert.deepEqual(result.manifest.fallback_clips, []);
    verifyAtlas(id, result);
    verifyPreview(id, result);
    for (const clip of Object.values(result.manifest.clips)) {
      clips++;
      frames += clip.frames.length;
      repeats += clip.frames.length - new Set(clip.frames.map(({ slot }) => slot)).size;
    }
  }
  assert.equal(clips, 119);
  assert.equal(frames, 435);
  assert.ok(repeats > 0);
  verifyPreview("gladiator", exportTemplate("gladiator", ["dash_forward"], "dash_forward"));
});

test("opt-in previews preserve every selected clip's native timing and playback order", () => {
  const templateId = "hunter";
  const clips = ["idle_forward", "cast_forward", "release_forward", "damage_forward", "mitigate_forward", "dead_forward", "dash_forward"];
  const pages = new Map(requiredBattlePages(catalog, templateId, clips).map(page => [page, processedPage(templateId, page)]));
  const gameExport = exportBattle({ catalog, templateId, pages, clips });
  assert.equal(gameExport.clipPreviews, undefined);
  const result = exportBattle({ catalog, templateId, pages, clips, includeClipPreviews: true });
  assert.deepEqual(Object.keys(result.clipPreviews), clips);
  assert.deepEqual(result.preview, result.clipPreviews[result.previewClip]);
  for (const [previewClip, preview] of Object.entries(result.clipPreviews)) verifyPreview(templateId, { previewClip, preview });
  assert.deepEqual(result.atlas, gameExport.atlas);
  assert.deepEqual(result.manifest, gameExport.manifest);
  assert.equal(result.loader, gameExport.loader);
});

test("release register overrides accept the first and last release frames and reject indexes outside the clip", () => {
  const templateId = "gladiator";
  const clips = ["release_forward"];
  const pages = new Map([[0, processedPage(templateId, 0)]]);
  const options = { catalog, templateId, pages, clips };
  const template = catalog.templates[templateId];
  const last = template.clips.release_forward.frames.length - 1;
  const legacy = exportBattle(options);
  assert.doesNotMatch(legacy.loader, /release_register_frame/);
  const defaultApplied = exportBattle({ ...options, applyReleaseRegisterFrame: true });
  assert.equal(defaultApplied.manifest.release_register_frame, template.release_register_frame);
  assert.match(defaultApplied.loader, /sprite.set\("release_register_frame", int\(manifest\["release_register_frame"\]\)\)/);
  for (const releaseRegisterFrame of [0, last]) {
    const result = exportBattle({ ...options, releaseRegisterFrame, applyReleaseRegisterFrame: true });
    assert.equal(result.manifest.release_register_frame, releaseRegisterFrame);
    assert.deepEqual(result.atlas, legacy.atlas);
    assert.deepEqual(result.preview, legacy.preview);
  }
  for (const releaseRegisterFrame of [-1, 0.5, last + 1, Infinity, NaN]) {
    assert.throws(() => exportBattle({ ...options, releaseRegisterFrame }), /release register frame.*0.*4/i);
  }
});

test("a complete two-sheet export installs only the seven new clips while a partial export retains native clips", () => {
  const templateId = "gladiator_4x4";
  const modern = JSON.parse(readFileSync(new URL("../reference/animation-templates/catalog-4x4.json", import.meta.url), "utf8"));
  const pages = new Map(requiredBattlePages(modern, templateId).map(page => [page, processedPage(templateId, page, modern)]));
  const full = exportBattle({ catalog: modern, templateId, pages, applyReleaseRegisterFrame: true });
  assert.match(full.loader, /var frames := SpriteFrames.new\(\)/);
  assert.doesNotMatch(full.loader, /sprite.sprite_frames.duplicate\(\)/);
  const partial = exportBattle({ catalog: modern, templateId, pages, clips: ["idle_forward"], applyReleaseRegisterFrame: true });
  assert.match(partial.loader, /sprite.sprite_frames.duplicate\(\)/);
  assert.doesNotMatch(partial.loader, /sprite.set\("release_register_frame"/);
});

const videoClips = ["idle_forward", "cast_forward", "release_forward"];
const singleClips = ["dash_forward", "damage_forward", "mitigate_forward", "dead_forward"];
const framePalette = [...videoClips, ...singleClips].flatMap((_, clip) => Array.from({ length: 8 }, (_, frame) =>
  [2, 50].map((row) => "#" + Buffer.from([clip + 1, frame + 1, row]).toString("hex"))).flat());

function tallFrames(clip, count) {
  const width = 80 * count;
  const rgba = Buffer.alloc(width * 68 * 4);
  for (let frame = 0; frame < count; frame++) {
    for (const row of [2, 50]) rgba.set([clip + 1, frame + 1, row, 255], (row * width + frame * 80 + 38) * 4);
  }
  return encodePng({ width, height: 68, rgba });
}

function championOptions(templateId = "sorcerer") {
  return {
    catalog, templateId, releaseRegisterFrame: 7, palette: framePalette,
    videos: Object.fromEntries(videoClips.map((clip, index) => [clip, { atlas: tallFrames(index, 8), fps: 8 }])),
    singles: Object.fromEntries(singleClips.map((clip, index) => [clip, tallFrames(index + 3, 1)])),
  };
}

test("a champion frame export packs every row at 80x68 and preserves the top, anchor and playback order", () => {
  const input = championOptions();
  const { atlas, manifest, preview, clipPreviews } = exportChampionBattle(input);
  assert.equal(manifest.scene, catalog.templates.sorcerer.scene);
  assert.deepEqual(manifest.frame_size, [80, 68]);
  assert.deepEqual(manifest.ground_origin, [38, 50]);
  assert.deepEqual(manifest.sprite_offset, [2, -16]);
  assert.deepEqual(manifest.atlas_size, [640, 272]);
  assert.deepEqual(manifest.fallback_clips, []);
  assert.equal(manifest.release_register_frame, 7);
  assert.equal(manifest.preview_clip, "release_forward");
  assert.equal(preview, clipPreviews.release_forward);
  const exportOrder = [...videoClips, ...singleClips];
  assert.deepEqual(Object.keys(manifest.clips), exportOrder);
  const packed = decodePng(atlas);
  for (const [index, name] of exportOrder.entries()) {
    const { frames, fps, loop } = manifest.clips[name];
    assert.equal(frames.length, index < 3 ? 8 : 1);
    const native = catalog.templates.sorcerer.clips[name];
    assert.equal(fps, index < 3 ? 8 : native.fps);
    assert.equal(loop, index < 3 ? name !== "release_forward" : native.loop);
    const animation = readAnimation(clipPreviews[name]);
    assert.equal(animation.plays, loop ? 0 : 1);
    assert.deepEqual(animation.frames.map(({ delay }) => delay), frames.map(({ weight }) => weight / fps));
    for (const [frame, { slot, weight }] of frames.entries()) {
      assert.equal(weight, index < 3 ? 1 : native.frames.reduce((sum, entry) => sum + entry.weight, 0));
      assert.equal(slot, index < 3 ? index * 8 + frame : 24 + index - 3);
      const region = manifest.slots[slot].region;
      assert.deepEqual(region.slice(2), [80, 68]);
      const source = decodePng(index < 3 ? input.videos[name].atlas : input.singles[name]);
      assert.deepEqual(cropPixels(packed, region), cropPixels(source, [frame * 80, 0, 80, 68]));
    }
  }
});

test("a champion frame export rejects incomplete, malformed or empty inputs and invalid release timing", () => {
  const input = championOptions();
  assert.throws(() => exportChampionBattle({ ...input, releaseRegisterFrame: undefined }), /release register frame.*0.*7/i);
  assert.throws(() => exportChampionBattle({ ...input, releaseRegisterFrame: 8 }), /release register frame.*0.*7/i);
  assert.throws(() => exportChampionBattle({ ...input, singles: { ...input.singles, dead_forward: undefined } }), /missing.*dead_forward/i);
  assert.throws(() => exportChampionBattle({ ...input, singles: { ...input.singles, dead_forward: tallFrames(6, 2) } }), /dead_forward.*80x68/i);
  const atlas = decodePng(input.videos.cast_forward.atlas);
  atlas.rgba[(2 * atlas.width + 38) * 4 + 3] = 128;
  assert.throws(() => exportChampionBattle({ ...input, videos: { ...input.videos, cast_forward: { atlas: encodePng(atlas), fps: 4 } } }), /cast_forward.*frame 0.*partial_alpha/i);
  atlas.rgba[(50 * atlas.width + 38) * 4 + 3] = 0;
  atlas.rgba[(2 * atlas.width + 38) * 4 + 3] = 0;
  assert.throws(() => exportChampionBattle({ ...input, videos: { ...input.videos, cast_forward: { atlas: encodePng(atlas), fps: 4 } } }), /cast_forward.*frame 0.*empty/i);
  assert.throws(() => exportChampionBattle({ ...input, palette: ["#abcdef"] }), /idle_forward.*frame 0.*palette/i);
});

test("single poses retain exceptional native loops and the duration of multi-frame native poses", () => {
  for (const [templateId, name] of [["bombard", "dead_forward"], ["sorcerer", "damage_forward"], ["butcher", "dash_forward"]]) {
    const native = catalog.templates[templateId].clips[name];
    const { manifest } = exportChampionBattle(championOptions(templateId));
    const clip = manifest.clips[name];
    assert.equal(clip.loop, native.loop);
    assert.equal(clip.fps, native.fps);
    assert.equal(clip.frames.length, 1);
    assert.equal(clip.frames[0].weight, native.frames.reduce((sum, frame) => sum + frame.weight, 0));
  }
});

test("the assembly command requires seven matching local receipts and an explicitly reviewed release index", (t) => {
  const workspace = mkdtempSync(join(tmpdir(), "aota-battle-assemble-"));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const modDir = "your_mods/guard";
  const preview = `${modDir}/.preview`;
  mkdirSync(join(workspace, preview, "static-pose-idle"), { recursive: true });
  const firstFrame = `${preview}/static-pose-idle/raw.png`;
  const approved = encodePng({ width: 1200, height: 1020, rgba: Buffer.alloc(1200 * 1020 * 4, 255) });
  writeFileSync(join(workspace, firstFrame), approved);
  const firstFrameSha256 = createHash("sha256").update(approved).digest("hex");
  const palette = framePalette;
  const args = [];
  const sources = {};
  for (const [i, clip] of [...videoClips, ...singleClips].entries()) {
    const slot = clip.replace(/_forward$/, "");
    const video = i < videoClips.length;
    const source = `${preview}/${video ? `battle-video-${clip}-` : "single-battle-frame-"}${slot}`;
    const dir = join(workspace, source);
    sources[clip] = dir;
    args.push(`--${slot}`, source);
    mkdirSync(dir);
    if (video) {
      const atlas = `${source}/atlas.png`;
      writeFileSync(join(workspace, atlas), tallFrames(i, 8));
      writeFileSync(join(dir, "process.json"), JSON.stringify({
        kind: "battle-video", version: 1, clip, atlas, palette, firstFrame, firstFrameSha256, fps: 8,
        addedColors: clip === "release_forward" ? ["#ffcc11"] : undefined,
        frameSize: [80, 68], groundOrigin: [38, 50], spriteOffset: [2, -16],
      }));
    } else {
      writeFileSync(join(dir, "asset.png"), tallFrames(i, 1));
      const receipt = i === 3
        ? { clip, references: [firstFrame], palette, size: "1200x1020" }
        : { action: "process", type: "single_battle_frame", clip, firstFrame, firstFrameSha256, palette };
      writeFileSync(join(dir, i === 3 ? "request.json" : "process.json"), JSON.stringify(receipt));
    }
  }
  const run = (out, ...extra) => spawnSync(process.execPath, [
    fileURLToPath(new URL("../tools/battle-assemble/run.mjs", import.meta.url)), "--mod-dir", modDir,
    "--template", "sorcerer", "--out", out, ...args, ...extra,
  ], { cwd: workspace, encoding: "utf8" });
  assert.match(run("guard").stderr, /reviewed.*release.*0.*7/i);
  for (const index of ["-1", "8", "07", "7.0"]) {
    assert.match(run("guard", `--release-register-frame=${index}`).stderr, /reviewed.*release.*0.*7/i);
  }
  assert(!existsSync(join(workspace, preview, "champion-battle-guard")));
  const accepted = run("guard", "--release-register-frame", "0");
  assert.equal(accepted.status, 0, accepted.stderr);
  const output = join(workspace, accepted.stdout.trim());
  const manifest = JSON.parse(readFileSync(join(output, "battle-animations.json")));
  assert.equal(manifest.release_register_frame, 0);
  for (const name of videoClips) {
    assert.equal(manifest.clips[name].fps, 8);
    assert.equal(manifest.clips[name].frames.length, 8);
  }
  assert.deepEqual(manifest.sprite_offset, [2, -16]);
  assert.equal(JSON.parse(readFileSync(join(output, "result.json"))).firstFrame, firstFrame);
  assert.match(run("guard", "--release-register-frame", "2").stderr, /output exists/i);
  writeFileSync(join(sources.release_forward, "release-register.json"), JSON.stringify({
    kind: "battle-video-release-register", version: 1, clip: "release_forward", releaseRegisterFrame: 7,
  }));
  const reviewed = run("second");
  assert.equal(reviewed.status, 0, reviewed.stderr);
  assert.equal(JSON.parse(readFileSync(join(workspace, reviewed.stdout.trim(), "battle-animations.json"))).release_register_frame, 7);
  const damageReceipt = join(sources.damage_forward, "process.json");
  const damage = JSON.parse(readFileSync(damageReceipt));
  writeFileSync(damageReceipt, JSON.stringify({ ...damage, clip: "dead_forward" }));
  assert.match(run("wrong").stderr, /damage_forward.*receipt/i);
  writeFileSync(damageReceipt, JSON.stringify({ ...damage, firstFrameSha256: "b".repeat(64) }));
  const stale = run("stale");
  assert.equal(stale.status, 0, stale.stderr);
  // A revised hit can use its own starting pose and colors. Older clips still carry hashes.
  const revised = `${preview}/revised.png`;
  writeFileSync(join(workspace, revised), approved);
  writeFileSync(damageReceipt, JSON.stringify({ ...damage, firstFrame: revised, palette: ["#abcdef"], firstFrameSha256: undefined }));
  const hitPath = join(sources.damage_forward, "asset.png");
  const hit = decodePng(readFileSync(hitPath));
  hit.rgba.set([171, 205, 239, 255], (2 * 80 + 38) * 4);
  writeFileSync(hitPath, encodePng(hit));
  rmSync(join(workspace, firstFrame));
  const mixed = run("mixed");
  assert.equal(mixed.status, 0, mixed.stderr);
  const mixedDir = join(workspace, mixed.stdout.trim());
  const mixedReceipt = JSON.parse(readFileSync(join(mixedDir, "result.json")));
  assert.equal(mixedReceipt.firstFrame, undefined);
  assert.ok(mixedReceipt.palette.includes("#abcdef"));
  assert.ok(mixedReceipt.palette.includes("#ffcc11"));
  const atlas = decodePng(readFileSync(join(mixedDir, "battle-atlas.png")));
  const hitSlot = manifest.clips.damage_forward.frames[0].slot;
  assert.deepEqual(cropPixels(atlas, manifest.slots[hitSlot].region).rgba, hit.rgba);
  assert.deepEqual(JSON.parse(readFileSync(join(mixedDir, "battle-animations.json"))), { ...manifest, release_register_frame: 7 });
});

test("the battle card command embeds seven clips and matched originals in one editable page", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "aota-battle-card-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspaceJob = "your_mods/guard/.preview/battle-art-guard";
  const directory = join(root, workspaceJob);
  mkdirSync(directory, { recursive: true });
  const templateId = "gladiator_4x4";
  const modernCatalog = JSON.parse(readFileSync(new URL("../reference/animation-templates/catalog-4x4.json", import.meta.url), "utf8"));
  const clips = ["idle_forward", "cast_forward", "release_forward", "damage_forward", "mitigate_forward", "dead_forward", "dash_forward"];
  const pages = new Map(requiredBattlePages(modernCatalog, templateId, clips).map(page => [page, processedPage(templateId, page, modernCatalog)]));
  const output = exportBattle({ catalog: modernCatalog, templateId, pages, clips, releaseRegisterFrame: 0, includeClipPreviews: true });
  const sources = [];
  const identity = encodePng({ width: 1, height: 1, rgba: Buffer.from([115, 70, 161, 255]) });
  const raw = encodePng({ width: 1, height: 1, rgba: Buffer.from([212, 70, 150, 255]) });
  for (const [page, bytes] of pages) {
    const pageJob = `your_mods/guard/.preview/battle-art-${page}`;
    const pageDirectory = join(root, pageJob);
    mkdirSync(pageDirectory);
    sources.push(`${pageJob}/page.png`);
    writeFileSync(join(pageDirectory, "page.png"), bytes);
    writeFileSync(join(pageDirectory, "result.json"), JSON.stringify({
      kind: "battle-page", template: templateId, page, palette: [page ? "#abcdef" : "#123abc"], source: `${pageJob}/raw.png`,
    }));
    if (page === 0) {
      writeFileSync(join(pageDirectory, "identity.png"), identity);
      writeFileSync(join(pageDirectory, "raw.png"), raw);
    }
  }
  writeFileSync(join(directory, "result.json"), JSON.stringify({ kind: "battle-assembly", template: templateId, sources }));
  writeFileSync(join(directory, "battle-animations.json"), JSON.stringify(output.manifest));
  // Pi's Electron runtime and the Node CLI can compress identical frames differently.
  const idatLength = output.atlas.readUInt32BE(33);
  assert.equal(output.atlas.toString("ascii", 37, 41), "IDAT");
  const idat = output.atlas.subarray(41, 41 + idatLength);
  const recompressed = deflateSync(inflateSync(idat), { level: 0 });
  const chunk = Buffer.alloc(12 + recompressed.length);
  chunk.writeUInt32BE(recompressed.length);
  chunk.write("IDAT", 4, "ascii");
  recompressed.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  const alternateAtlas = Buffer.concat([output.atlas.subarray(0, 33), chunk, output.atlas.subarray(45 + idatLength)]);
  assert.notDeepEqual(alternateAtlas, output.atlas);
  assert.deepEqual(decodePng(alternateAtlas), decodePng(output.atlas));
  writeFileSync(join(directory, "battle-atlas.png"), alternateAtlas);
  const script = fileURLToPath(new URL("../tools/art-card/render-battle.mjs", import.meta.url));
  const args = [script, "--job", workspaceJob, "--name", 'Guard <name> & "test"'];
  const render = (...extra) => {
    const run = spawnSync(process.execPath, [...args, ...extra], { cwd: root, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), `${workspaceJob}/design-card.modpage.html`);
    return readFileSync(join(directory, "design-card.modpage.html"), "utf8");
  };
  const html = render("--lang", "en", "--suggestion", "  Keep <gold> & blue.  ", "--suggestion", " ");
  assert.match(html, /<html lang="en"/);
  assert.match(html, /<title>Guard &lt;name&gt; &amp; &quot;test&quot;<\/title>/);
  assert.match(html, /Frame 1 \(index 0\)/);
  assert.match(html, /Original frame 2 \(index 1\)/);
  assert.match(html, /#ABCDEF/);
  assert.match(html, /#123ABC/);
  const stockAtlas = decodePng(readFileSync(new URL("../reference/art-samples/champion-spritesheet/gladiator.png", import.meta.url)));
  const newAtlas = decodePng(output.atlas);
  const template = modernCatalog.templates[templateId];
  for (const [clip, originalIndex, generatedIndex] of [["idle_forward", 0, 0], ["release_forward", 1, 0]]) {
    const originalSlot = template.clips[clip].frames[originalIndex].slot;
    const generatedSlot = output.manifest.clips[clip].frames[generatedIndex].slot;
    const originalStill = encodePng(cropPixels(stockAtlas, template.slots[originalSlot].source_region));
    const generatedStill = encodePng(cropPixels(newAtlas, output.manifest.slots[generatedSlot].region));
    assert.ok(html.includes(originalStill.toString("base64")), `Missing original ${clip} still`);
    assert.ok(html.includes(generatedStill.toString("base64")), `Missing generated ${clip} still`);
  }
  assert.match(html, /#123ABC/);
  assert.match(html, /<section class="suggestions"[\s\S]*<li>Keep &lt;gold&gt; &amp; blue\.<\/li>/);
  assert.match(html, /<textarea[^>]*name="battle-animation-feedback"/);
  assert.doesNotMatch(html, /<script|<img\b(?![^>]*src="data:image\/)/i);
  for (const preview of Object.values(output.clipPreviews)) assert.ok(html.includes(preview.toString("base64")));
  for (const clip of ["idle_forward", "release_forward"]) {
    const original = readFileSync(new URL(`../reference/art-samples/animation/${clip}/gladiator.apng`, import.meta.url));
    assert.ok(html.includes(original.toString("base64")));
  }
  for (const image of [...pages.values(), identity, raw]) assert.ok(html.includes(image.toString("base64")));
  const repository = fileURLToPath(new URL("../", import.meta.url));
  const markedPage = await loadBattlePage(repository, templateId, 0, modernCatalog);
  assert.ok(html.includes(markBattleReleaseFrame(markedPage, 0).toString("base64")));
  assert.ok(!html.includes(markedPage.png.toString("base64")));
  assert.match(render("--lang", "zh"), /第 1 帧（索引 0）/);
  assert.doesNotMatch(readFileSync(join(directory, "design-card.modpage.html"), "utf8"), /<section class="suggestions"/);

  const releaseJob = join(directory, "..", "battle-art-0");
  const largeIdentity = encodePng({ width: 1200, height: 1200, rgba: Buffer.alloc(1200 * 1200 * 4, 255) });
  const largeRaw = encodePng({ width: 1536, height: 1024, rgba: Buffer.alloc(1536 * 1024 * 4, 255) });
  writeFileSync(join(releaseJob, "identity.png"), largeIdentity);
  writeFileSync(join(releaseJob, "raw.png"), largeRaw);
  const compact = render("--lang", "zh");
  for (const source of [largeIdentity, largeRaw]) {
    assert(!compact.includes(source.toString("base64")), "the embedded card should use a smaller inspection image");
  }
});

test("missing pages, malformed page dimensions and empty used cells fail instead of emitting incomplete clips", () => {
  const templateId = "hunter";
  const clips = ["release_forward"];
  assert.deepEqual(requiredBattlePages(catalog, templateId, clips), [0, 1, 2]);
  const params = { catalog, templateId, clips };
  const pages = new Map([[0, processedPage(templateId, 0)]]);
  assert.throws(() => exportBattle({ ...params, pages }), /Missing processed battle pages: 1, 2/);
  pages.set(1, processedPage(templateId, 1));
  pages.set(2, processedPage(templateId, 2));
  assert.throws(() => exportBattle({ ...params, previewClip: "idle_forward", pages }), /Preview clip.*not selected/);
  for (const selection of [[], ["unknown"], ["release_forward", "release_forward"]]) {
    assert.throws(() => requiredBattlePages(catalog, templateId, selection), /clip/i);
  }
  const empty = decodePng(pages.get(2));
  empty.rgba.fill(0);
  pages.set(2, encodePng(empty));
  assert.throws(() => exportBattle({ ...params, pages }), /slot.*empty/i);
  pages.set(2, encodePng({ width: 1, height: 1, rgba: Buffer.alloc(4) }));
  assert.throws(() => exportBattle({ ...params, pages }), /page 2.*288x128/i);
});

const godot = process.env.GODOT_BIN || ["/Applications/Godot.app/Contents/MacOS/Godot", "/opt/homebrew/bin/godot", "/usr/bin/godot"]
  .find(existsSync);

test("Godot loads the full tall prefab before the native sprite caches its X offset", { skip: !godot }, (t) => {
  const directory = mkdtempSync(join(tmpdir(), "aota-tall-prefab-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { atlas, manifest, loader } = exportChampionBattle(championOptions());
  writeFileSync(join(directory, manifest.atlas), atlas);
  writeFileSync(join(directory, "battle-animations.json"), JSON.stringify({ ...manifest, scene: "res://native.tscn" }));
  writeFileSync(join(directory, "battle-loader.gd"), loader);
  writeFileSync(join(directory, "project.godot"), `config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n`);
  writeFileSync(join(directory, "native.gd"), `extends AnimatedSprite2D
@export var release_register_frame: int = 1
@export var visual_top_offset := Vector2(0, -28)
@onready var starting_x := offset.x

func change_facing(mirrored: bool) -> void:
    flip_h = mirrored
    offset.x = -starting_x if mirrored else starting_x
`);
  writeFileSync(join(directory, "native.tscn"), `[gd_scene load_steps=3 format=3]
[ext_resource type="Script" path="res://native.gd" id="1"]
[sub_resource type="SpriteFrames" id="frames"]
animations = [{"frames": [], "loop": true, "name": "victory_forward", "speed": 5.0}]
[node name="NativeSprite" type="AnimatedSprite2D"]
offset = Vector2(1, -9)
sprite_frames = SubResource("frames")
animation = &"victory_forward"
script = ExtResource("1")
`);
  writeFileSync(join(directory, "check.gd"), `extends SceneTree

func _initialize() -> void:
    call_deferred("check")

func check() -> void:
    var loader := preload("res://battle-loader.gd")
    var prefab := loader.build_prefab("res://")
    if prefab == null:
        quit(1)
        return
    var sprite := prefab.instantiate() as AnimatedSprite2D
    if sprite.offset != Vector2(2, -16) or sprite.animation != &"idle_forward" or sprite.get("release_register_frame") != 7:
        quit(2)
        return
    root.add_child(sprite)
    var frames := sprite.sprite_frames
    if frames.has_animation("victory_forward") or frames.get_animation_names().size() != 7 or sprite.get("visual_top_offset") != Vector2(0, -28):
        quit(3)
        return
    for mirrored in [false, true, false]:
        sprite.change_facing(mirrored)
        if sprite.offset != Vector2(-2 if mirrored else 2, -16) or sprite.flip_h != mirrored:
            quit(4)
            return
    var frame := frames.get_frame_texture("release_forward", 7) as AtlasTexture
    if frame == null or frame.region.size != Vector2(80, 68) or frame.get_image().get_pixel(38, 2).a != 1.0 or not frame.filter_clip:
        quit(5)
        return
    print("Tall prefab verified")
    sprite.free()
    quit()
`);
  const run = spawnSync(godot, ["--headless", "--path", directory, "--log-file", join(directory, "godot.log"), "--script", "check.gd"], {
    encoding: "utf8", timeout: 15_000,
  });
  assert.equal(run.status, 0, `${run.error ?? ""}\n${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, /Tall prefab verified/);
});

test("Godot can load the loose PNG without importing it and preserve an original clip", { skip: !godot }, () => {
  const directory = mkdtempSync(join(tmpdir(), "aota-battle-export-"));
  try {
    const templateId = "hunter";
    const clips = ["release_forward"];
    const pages = new Map(requiredBattlePages(catalog, templateId, clips).map((page) => [page, processedPage(templateId, page)]));
    const atlasFilename = "loose-atlas.png";
    const manifestFilename = "loose-animation.json";
    const result = exportBattle({ catalog, templateId, pages, clips, atlasFilename, manifestFilename });
    const override = exportBattle({
      catalog, templateId, pages, clips, atlasFilename, manifestFilename: "override.json",
      releaseRegisterFrame: 0, applyReleaseRegisterFrame: true,
    });
    const release = result.manifest.clips.release_forward;
    writeFileSync(join(directory, atlasFilename), result.atlas);
    writeFileSync(join(directory, manifestFilename), JSON.stringify({ ...result.manifest, scene: "res://native.tscn" }));
    writeFileSync(join(directory, "replacement.gd"), result.loader);
    writeFileSync(join(directory, "override.json"), JSON.stringify({ ...override.manifest, scene: "res://native.tscn" }));
    writeFileSync(join(directory, "override.gd"), override.loader);
    writeFileSync(join(directory, "native.gd"), 'extends AnimatedSprite2D\n@export var release_register_frame: int = 1\n');
    writeFileSync(join(directory, "project.godot"), `config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n`);
    writeFileSync(join(directory, "check.gd"), `extends SceneTree

func _initialize() -> void:
    var native := AnimatedSprite2D.new()
    native.set_script(preload("res://native.gd"))
    native.offset = Vector2(2, -10)
    native.flip_h = true
    native.sprite_frames = SpriteFrames.new()
    native.sprite_frames.add_animation("idle_forward")
    native.sprite_frames.set_animation_speed("idle_forward", 15.0)
    native.sprite_frames.add_frame("idle_forward", GradientTexture2D.new(), 0.75)
    native.sprite_frames.add_animation("release_forward")
    native.sprite_frames.add_frame("release_forward", GradientTexture2D.new(), 1.0)
    native.animation = "idle_forward"
    var native_scene := PackedScene.new()
    if native_scene.pack(native) != OK or ResourceSaver.save(native_scene, "res://native.tscn") != OK:
        quit(1)
        return
    var loader := preload("res://replacement.gd")
    var patched = loader.build_prefab("res://")
    if patched == null:
        quit(2)
        return
    var restored := patched.instantiate() as AnimatedSprite2D
    var frames := restored.sprite_frames
    var untouched := native.sprite_frames
    var first := frames.get_frame_texture("release_forward", 0) as AtlasTexture
    var second := frames.get_frame_texture("release_forward", 1) as AtlasTexture
    if frames.get_frame_count("release_forward") != ${release.frames.length} or frames.get_animation_loop("release_forward") or frames.get_animation_speed("release_forward") != ${release.fps}.0:
        quit(3)
        return
    if frames.get_frame_duration("release_forward", 0) != ${release.frames[0].weight}.0 or frames.get_frame_duration("release_forward", 1) != ${release.frames[1].weight}.0:
        quit(4)
        return
    if first == null or second == null or first.atlas != second.atlas or first.region == second.region:
        quit(5)
        return
    if frames.get_frame_texture("release_forward", 6) != frames.get_frame_texture("release_forward", 8):
        quit(9)
        return
    if frames.get_animation_speed("idle_forward") != 15.0 or frames.get_frame_duration("idle_forward", 0) != 0.75 or not frames.get_frame_texture("idle_forward", 0) is GradientTexture2D:
        quit(6)
        return
    if restored.offset != Vector2(2, -10) or not restored.flip_h or restored.animation != &"idle_forward" or untouched.get_frame_count("release_forward") != 1:
        quit(7)
        return
    if not loader.apply(native, "res://") or not loader.apply(native, "res://") or native.sprite_frames.get_frame_count("release_forward") != ${release.frames.length} or untouched.get_frame_count("release_forward") != 1:
        quit(8)
        return
    if restored.get("release_register_frame") != 1:
        quit(10)
        return
    var override := preload("res://override.gd")
    var override_prefab := override.build_prefab("res://")
    if override_prefab == null:
        quit(11)
        return
    var overridden := override_prefab.instantiate()
    if overridden.get("release_register_frame") != 0 or not override.apply(native, "res://") or native.get("release_register_frame") != 0:
        quit(12)
        return
    var plain := AnimatedSprite2D.new()
    plain.sprite_frames = SpriteFrames.new()
    if not override.apply(plain, "res://"):
        quit(13)
        return
    print("Battle export loader verified")
    plain.free()
    overridden.free()
    restored.free()
    native.free()
    quit()
`);
    const run = spawnSync(godot, ["--headless", "--path", directory, "--log-file", join(directory, "godot.log"), "--script", "check.gd"], {
      encoding: "utf8", timeout: 15_000,
    });
    assert.equal(run.status, 0, `${run.error ?? ""}\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /Battle export loader verified/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
