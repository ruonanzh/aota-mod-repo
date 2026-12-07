import { decodePng, encodeApng, encodePng, type PngImage } from "./art-png.ts";
import type { BattleCatalog } from "./battle-art.ts";
import { BATTLE_FRAME_SIZE, BATTLE_GROUND_ORIGIN, BATTLE_SPRITE_OFFSET, measureBattleFrame } from "./champion-battle-geometry.ts";
import { cropPixels, newImage, normalizePalette, type ArtCrop, type ArtSize } from "./static-art.ts";

type BattleTemplate = BattleCatalog["templates"][string];
type BattleClip = BattleTemplate["clips"][string];

interface ExportSlot {
  page: number;
  cell: number;
  source_region: ArtCrop;
  region: ArtCrop;
}

interface SourceSlot extends Omit<ExportSlot, "region"> {
  slot: number;
  image: PngImage;
  label: string;
}

export interface BattleExportManifest {
  schema_version: 1;
  template: string;
  steam_build: string;
  pack_index: string;
  scene: string;
  source: string;
  atlas: string;
  atlas_size: ArtSize;
  frame_size: ArtSize;
  sprite_offset: ArtSize;
  ground_origin: ArtSize;
  is_single_sided: true;
  facing: string;
  release_register_frame: number;
  pages: number[];
  preview_clip: string;
  clips: Record<string, BattleClip>;
  fallback_clips: string[];
  slots: Record<number, ExportSlot>;
}

interface BattleExportOptions {
  catalog: BattleCatalog;
  templateId: string;
  pages: ReadonlyMap<number, Buffer>;
  clips?: readonly string[];
  previewClip?: string;
  releaseRegisterFrame?: number;
  applyReleaseRegisterFrame?: boolean;
  includeClipPreviews?: boolean;
  atlasFilename?: string;
  manifestFilename?: string;
}

export const BATTLE_VIDEO_CLIPS = ["idle_forward", "cast_forward", "release_forward"] as const;
export const BATTLE_SINGLE_CLIPS = ["dash_forward", "damage_forward", "mitigate_forward", "dead_forward"] as const;
type VideoClip = typeof BATTLE_VIDEO_CLIPS[number];
type SingleClip = typeof BATTLE_SINGLE_CLIPS[number];

interface ChampionBattleExportOptions {
  catalog: BattleCatalog;
  templateId: string;
  singles: Readonly<Record<SingleClip, Buffer>>;
  videos: Readonly<Record<VideoClip, { atlas: Buffer; fps: number }>>;
  palette: readonly string[];
  releaseRegisterFrame: number;
}

function selectClips(catalog: BattleCatalog, templateId: string, selection?: readonly string[]) {
  if (!Object.hasOwn(catalog.templates, templateId)) throw new Error(`Unknown battle template ${templateId}.`);
  const template = catalog.templates[templateId];
  const names = selection ?? Object.keys(template.clips);
  if (!names.length || new Set(names).size !== names.length) throw new Error("Select one or more distinct battle clips.");
  for (const name of names) {
    if (!Object.hasOwn(template.clips, name)) throw new Error(`Unknown clip ${name} for battle template ${templateId}.`);
  }
  const clips = Object.fromEntries(names.map((name) => [name, template.clips[name]]));
  const slots = [...new Set(Object.values(clips).flatMap(({ frames }) => frames.map(({ slot }) => slot)))].sort((a, b) => a - b);
  const pages = [...new Set(slots.map((slot) => template.slots[slot].page))].sort((a, b) => a - b);
  return { template, names, clips, slots, pages };
}

export function requiredBattlePages(catalog: BattleCatalog, templateId: string, clips?: readonly string[]): number[] {
  return selectClips(catalog, templateId, clips).pages;
}

function assetBasename(filename: string, extension: string): string {
  if (!filename.toLowerCase().endsWith(extension) || /[<>:"/\\|?*\u0000-\u001f]/.test(filename)) {
    throw new Error(`Expected a ${extension} asset basename.`);
  }
  return filename;
}

function frameDelay(weight: number, fps: number): [number, number] {
  const decimalPlaces = (number: number) => String(number).split(".")[1]?.length ?? 0;
  const scale = 10 ** Math.max(decimalPlaces(weight), decimalPlaces(fps));
  const numerator = Math.round(weight * scale);
  const denominator = Math.round(fps * scale);
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) ||
      numerator < 1 || denominator < 1 || numerator / scale !== weight || denominator / scale !== fps) {
    throw new Error(`Cannot express battle frame delay ${weight}/${fps} as a PNG fraction.`);
  }
  let divisor = numerator, remainder = denominator;
  while (remainder !== 0) [divisor, remainder] = [remainder, divisor % remainder];
  if (numerator / divisor > 65535 || denominator / divisor > 65535) {
    throw new Error(`Battle frame delay ${weight}/${fps} exceeds the PNG fraction range.`);
  }
  return [numerator / divisor, denominator / divisor];
}

function checkReleaseFrame(frame: number, lastReleaseFrame: number): void {
  if (!Number.isSafeInteger(frame) || frame < 0 || frame > lastReleaseFrame) {
    throw new Error(`Battle release register frame must be an integer from 0 to ${lastReleaseFrame}.`);
  }
}

function packBattleSlots(source: SourceSlot[], columns: number, [frameWidth, frameHeight]: ArtSize) {
  const atlasColumns = Math.min(columns, source.length);
  const width = atlasColumns * frameWidth;
  const height = Math.ceil(source.length / atlasColumns) * frameHeight;
  const atlas = newImage(width, height);
  const slots: Record<number, ExportSlot> = {};
  const images = new Map<number, PngImage>();
  for (const [index, { slot, page, cell, source_region, image, label }] of source.entries()) {
    const x = (index % atlasColumns) * frameWidth;
    const y = Math.floor(index / atlasColumns) * frameHeight;
    if (!image.rgba.some((alpha, offset) => offset % 4 === 3 && alpha > 0)) {
      throw new Error(`${label} is empty.`);
    }
    for (let row = 0; row < frameHeight; row++) {
      image.rgba.copy(atlas.rgba, ((y + row) * width + x) * 4, row * frameWidth * 4, (row + 1) * frameWidth * 4);
    }
    images.set(slot, image);
    slots[slot] = { page, cell, source_region, region: [x, y, frameWidth, frameHeight] };
  }
  return { atlas, slots, images };
}

function encodeBattlePreviews(manifest: BattleExportManifest, images: ReadonlyMap<number, PngImage>, includeClipPreviews: boolean) {
  const encodeClip = (clip: BattleClip) => encodeApng(clip.frames.map(({ slot, weight }) => ({
    image: images.get(slot)!, delay: frameDelay(weight, clip.fps),
  })), clip.loop);
  const clipPreviews = includeClipPreviews
    ? Object.fromEntries(Object.entries(manifest.clips).map(([name, clip]) => [name, encodeClip(clip)]))
    : undefined;
  const preview = clipPreviews?.[manifest.preview_clip] ?? encodeClip(manifest.clips[manifest.preview_clip]);
  return { preview, previewClip: manifest.preview_clip, ...(clipPreviews && { clipPreviews }) };
}

export function exportBattle({
  catalog,
  templateId,
  pages,
  clips: selection,
  previewClip,
  releaseRegisterFrame,
  applyReleaseRegisterFrame = releaseRegisterFrame !== undefined,
  includeClipPreviews = false,
  atlasFilename = "battle-atlas.png",
  manifestFilename = "battle-animations.json",
}: BattleExportOptions) {
  const selected = selectClips(catalog, templateId, selection);
  const { template, clips } = selected;
  const releaseFrame = releaseRegisterFrame === undefined ? template.release_register_frame : releaseRegisterFrame;
  checkReleaseFrame(releaseFrame, template.clips.release_forward.frames.length - 1);
  const previewName = previewClip ?? (Object.hasOwn(clips, "release_forward") ? "release_forward" : selected.names[0]);
  if (!Object.hasOwn(clips, previewName)) throw new Error(`Preview clip ${previewName} is not selected for export.`);
  const atlasName = assetBasename(atlasFilename, ".png");
  const manifestName = assetBasename(manifestFilename, ".json");
  const missing = selected.pages.filter((page) => !pages.has(page));
  if (missing.length) throw new Error(`Missing processed battle pages: ${missing.join(", ")}.`);

  const [frameWidth, frameHeight] = template.frame_size;
  const { columns, rows } = catalog.layout;
  const sourcePages = new Map<number, PngImage>();
  for (const page of selected.pages) {
    const image = decodePng(pages.get(page)!);
    const pageWidth = columns * frameWidth;
    const pageHeight = rows * frameHeight;
    if (image.width !== pageWidth || image.height !== pageHeight) {
      throw new Error(`Processed battle page ${page} must be ${pageWidth}x${pageHeight}.`);
    }
    sourcePages.set(page, image);
  }
  const source = selected.slots.map((slot) => {
    const { page, cell, source_region } = template.slots[slot];
    const image = cropPixels(sourcePages.get(page)!, [
      (cell % columns) * frameWidth, Math.floor(cell / columns) * frameHeight, frameWidth, frameHeight,
    ]);
    return { slot, page, cell, source_region, image, label: `Battle slot ${slot} on processed page ${page}` };
  });
  const { atlas, slots, images } = packBattleSlots(source, columns, template.frame_size);

  const manifest: BattleExportManifest = {
    schema_version: 1,
    template: templateId,
    steam_build: catalog.steam_build,
    pack_index: catalog.pack_index,
    scene: template.scene,
    source: template.source,
    atlas: atlasName,
    atlas_size: [atlas.width, atlas.height],
    frame_size: template.frame_size,
    sprite_offset: template.sprite_offset,
    ground_origin: template.ground_origin,
    is_single_sided: true,
    facing: template.facing,
    release_register_frame: releaseFrame,
    pages: selected.pages,
    preview_clip: previewName,
    clips,
    fallback_clips: Object.keys(template.clips).filter((name) => !Object.hasOwn(clips, name)),
    slots,
  };
  const includesRelease = Object.hasOwn(clips, "release_forward");
  // A complete compact set replaces the champion. Optional one-shots from
  // the stock pose reference would otherwise flash the old champion on screen.
  const completeCompactSet = templateId.endsWith("_4x4") && manifest.fallback_clips.length === 0;
  return {
    atlas: encodePng(atlas), manifest,
    ...encodeBattlePreviews(manifest, images, includeClipPreviews),
    loader: buildLoader(manifestName, { applyReleaseRegisterFrame: applyReleaseRegisterFrame && includesRelease, replaceFrames: completeCompactSet }),
  };
}

export function exportChampionBattle({ catalog, templateId, singles, videos, palette, releaseRegisterFrame }: ChampionBattleExportOptions) {
  if (!Object.hasOwn(catalog.templates, templateId)) throw new Error(`Unknown battle template ${templateId}.`);
  const template = catalog.templates[templateId];
  const [frameWidth, frameHeight] = BATTLE_FRAME_SIZE;
  const videoFrameCount = 8;
  checkReleaseFrame(releaseRegisterFrame, videoFrameCount - 1);
  const colors = normalizePalette(palette);
  const inputs = [
    ...BATTLE_VIDEO_CLIPS.map((name) => ({
      name, bytes: videos[name]?.atlas, fps: videos[name]?.fps, count: videoFrameCount, loop: name !== "release_forward", weight: 1,
    })),
    ...BATTLE_SINGLE_CLIPS.map((name) => {
      const native = template.clips[name];
      if (!native) throw new Error(`Missing ${name} in battle template ${templateId}.`);
      return { name, bytes: singles[name], fps: native.fps, count: 1, loop: native.loop,
        weight: native.frames.reduce((sum, frame) => sum + frame.weight, 0) };
    }),
  ];
  const source: SourceSlot[] = [];
  const clips: Record<string, BattleClip> = {};
  for (const [page, { name, bytes, fps, count, loop, weight }] of inputs.entries()) {
    if (!bytes) throw new Error(`Missing champion battle clip ${name}.`);
    if (fps === undefined || !Number.isFinite(fps) || fps <= 0) throw new Error(`Invalid playback speed for ${name}.`);
    const image = decodePng(bytes);
    const width = frameWidth * count;
    if (image.width !== width || image.height !== frameHeight) {
      throw new Error(`Champion battle clip ${name} must be ${width}x${frameHeight}.`);
    }
    const clip: BattleClip = { fps, loop, frames: [] };
    for (let cell = 0; cell < count; cell++) {
      const slot = source.length;
      const region: ArtCrop = [cell * frameWidth, 0, frameWidth, frameHeight];
      const cropped = cropPixels(image, region);
      const label = `${name} frame ${cell}`;
      const check = measureBattleFrame(cropped, colors);
      if (!check.ok) throw new Error(`${label}: ${check.issues.join(", ")}.`);
      source.push({ slot, page, cell, source_region: region, image: cropped, label });
      clip.frames.push({ slot, weight });
    }
    clips[name] = clip;
  }
  const { atlas, slots, images } = packBattleSlots(source, videoFrameCount, BATTLE_FRAME_SIZE);
  const manifest: BattleExportManifest = {
    schema_version: 1,
    template: templateId,
    steam_build: catalog.steam_build,
    pack_index: catalog.pack_index,
    scene: template.scene,
    source: template.source,
    atlas: "battle-atlas.png",
    atlas_size: [atlas.width, atlas.height],
    frame_size: BATTLE_FRAME_SIZE,
    sprite_offset: BATTLE_SPRITE_OFFSET,
    ground_origin: BATTLE_GROUND_ORIGIN,
    is_single_sided: true,
    facing: template.facing,
    release_register_frame: releaseRegisterFrame,
    pages: inputs.map((_, index) => index),
    preview_clip: "release_forward",
    clips,
    fallback_clips: [],
    slots,
  };
  return {
    atlas: encodePng(atlas), manifest,
    ...encodeBattlePreviews(manifest, images, true),
    loader: buildLoader("battle-animations.json", { applyReleaseRegisterFrame: true, replaceFrames: true, applyGeometry: true }),
  };
}

function buildLoader(manifestFilename: string, { applyReleaseRegisterFrame, replaceFrames, applyGeometry = false }: {
  applyReleaseRegisterFrame: boolean;
  replaceFrames: boolean;
  applyGeometry?: boolean;
}): string {
  const setupFrames = replaceFrames ? `# Use only the complete set of newly generated clips.
    var frames := SpriteFrames.new()
    frames.remove_animation("default")` : `# The template retains its native script, geometry, mirror rules and other clips.
    var frames := sprite.sprite_frames.duplicate() as SpriteFrames`;
  const setReleaseRegisterFrame = applyReleaseRegisterFrame ? `
    if "release_register_frame" in sprite:
        sprite.set("release_register_frame", int(manifest["release_register_frame"]))` : "";
  const checkTree = applyGeometry ? `
    if sprite.is_inside_tree():
        push_error("Apply champion battle frames before the native sprite enters the scene tree.")
        return false` : "";
  const setGeometry = applyGeometry ? `
    # UnitSprite._ready reads offset.x for its direction changes.
    var sprite_offset: Array = manifest["sprite_offset"]
    sprite.centered = true
    sprite.offset = Vector2(sprite_offset[0], sprite_offset[1])
    sprite.animation = &"idle_forward"` : "";
  const applyComment = applyGeometry
    ? "# Apply to a fresh template instance before adding it to the scene tree."
    : "# Use on an instance of the exported template, or build a new prefab below.";
  return `extends RefCounted

const MANIFEST_FILE = ${JSON.stringify(manifestFilename)}

${applyComment}
static func apply(sprite: AnimatedSprite2D, asset_dir: String) -> bool:
    var manifest := _read_manifest(asset_dir)
    return not manifest.is_empty() and _apply(sprite, asset_dir, manifest)

static func build_prefab(asset_dir: String) -> PackedScene:
    var manifest := _read_manifest(asset_dir)
    if manifest.is_empty():
        return null
    var native := load(manifest["scene"]) as PackedScene
    if native == null:
        push_error("Cannot load the battle animation's template scene.")
        return null
    var instance := native.instantiate()
    var sprite := instance as AnimatedSprite2D
    if sprite == null or not _apply(sprite, asset_dir, manifest):
        instance.free()
        return null
    sprite.scene_file_path = ""
    var prefab := PackedScene.new()
    var error := prefab.pack(sprite)
    sprite.free()
    if error != OK:
        push_error("Cannot pack the battle animation's sprite scene.")
        return null
    return prefab

static func _read_manifest(asset_dir: String) -> Dictionary:
    var path := asset_dir.path_join(MANIFEST_FILE)
    var manifest: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
    if not manifest is Dictionary or manifest.get("schema_version") != 1:
        push_error("Cannot read the battle animation manifest: " + path)
        return {}
    return manifest

static func _apply(sprite: AnimatedSprite2D, asset_dir: String, manifest: Dictionary) -> bool:
    if sprite == null or sprite.sprite_frames == null:
        push_error("The battle animation template has no SpriteFrames.")
        return false${checkTree}
    var path := asset_dir.path_join(manifest["atlas"])
    var image := Image.new()
    if image.load_png_from_buffer(FileAccess.get_file_as_bytes(path)) != OK:
        push_error("Cannot load the battle animation atlas: " + path)
        return false
    var size: Array = manifest["atlas_size"]
    if image.get_size() != Vector2i(size[0], size[1]):
        push_error("Wrong dimensions for the battle animation atlas: " + path)
        return false
    var sheet := ImageTexture.create_from_image(image)
    var textures := {}
    for slot in manifest["slots"]:
        var region: Array = manifest["slots"][slot]["region"]
        var frame := AtlasTexture.new()
        frame.atlas = sheet
        frame.region = Rect2(region[0], region[1], region[2], region[3])
        frame.filter_clip = true
        textures[slot] = frame

    ${setupFrames}
    for name in manifest["clips"]:
        var clip: Dictionary = manifest["clips"][name]
        if frames.has_animation(name):
            frames.clear(name)
        else:
            frames.add_animation(name)
        frames.set_animation_speed(name, clip["fps"])
        frames.set_animation_loop(name, clip["loop"])
        for entry in clip["frames"]:
            frames.add_frame(name, textures[str(int(entry["slot"]))], entry["weight"])
    sprite.sprite_frames = frames${setGeometry}${setReleaseRegisterFrame}
    return true
`;
}
