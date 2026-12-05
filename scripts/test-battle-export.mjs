import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { decodePng, encodePng } from "../.pi/lib/art-png.ts";
import { exportBattle, requiredBattlePages } from "../.pi/lib/battle-export.ts";

const catalog = JSON.parse(readFileSync(new URL("../reference/animation-templates/catalog.json", import.meta.url), "utf8"));

function processedPage(templateId, page) {
  const template = catalog.templates[templateId];
  const [w, h] = template.frame_size;
  const { columns, rows } = catalog.layout;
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

test("Godot can load the loose PNG without importing it and preserve an original clip", { skip: !godot }, () => {
  const directory = mkdtempSync(join(tmpdir(), "aota-battle-export-"));
  try {
    const templateId = "hunter";
    const clips = ["release_forward"];
    const pages = new Map(requiredBattlePages(catalog, templateId, clips).map((page) => [page, processedPage(templateId, page)]));
    const atlasFilename = "loose-atlas.png";
    const manifestFilename = "loose-animation.json";
    const result = exportBattle({ catalog, templateId, pages, clips, atlasFilename, manifestFilename });
    const release = result.manifest.clips.release_forward;
    writeFileSync(join(directory, atlasFilename), result.atlas);
    writeFileSync(join(directory, manifestFilename), JSON.stringify({ ...result.manifest, scene: "res://native.tscn" }));
    writeFileSync(join(directory, "replacement.gd"), result.loader);
    writeFileSync(join(directory, "project.godot"), `config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n`);
    writeFileSync(join(directory, "check.gd"), `extends SceneTree

func _initialize() -> void:
    var native := AnimatedSprite2D.new()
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
    print("Battle export loader verified")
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
