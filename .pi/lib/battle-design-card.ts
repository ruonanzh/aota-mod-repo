import { basename, dirname, join } from "node:path";
import {
  checkedPath, imageUri, MAX_REFERENCE_BYTES, modFile, PLAYER_REFERENCE_FILES, readChecked,
} from "./art-tool-files.ts";
import { decodePng, encodePng, readPngSize, type PngImage } from "./art-png.ts";
import type { BattleTemplate } from "./battle-art.ts";
import type { BattleExportManifest } from "./battle-export.ts";
import { blitNearest, cropPixels, newImage, normalizePalette, validCrop } from "./static-art.ts";
import { BATTLE_FRAME_SIZE, BATTLE_GROUND_ORIGIN } from "./champion-battle-geometry.ts";

export const BATTLE_DESIGN_CARD = "design-card.modpage.html";

function originalTemplateId(templateId: string) {
  const id = templateId.replace(/_4x4$/, "");
  if (!/^[a-z0-9_]+$/.test(id)) throw new Error("INVALID_BATTLE_TEMPLATE");
  return id;
}

export function readBattleOriginalSheet(repository: string, templateId: string) {
  const id = originalTemplateId(templateId);
  return readChecked(repository, join(repository, "reference", "art-samples", "champion-spritesheet", `${id}.png`), MAX_REFERENCE_BYTES);
}

export function alignedBastionFrame(sheet: PngImage, bastion: BattleTemplate, slot: number): PngImage {
  const original = cropPixels(sheet, bastion.slots[slot].source_region);
  const canvas = newImage(...BATTLE_FRAME_SIZE);
  const [x, y] = BATTLE_GROUND_ORIGIN;
  const [ox, oy] = bastion.ground_origin;
  if (!validCrop([x - ox, y - oy, original.width, original.height], BATTLE_FRAME_SIZE)) throw new Error("INVALID_STATIC_POSE_REFERENCE");
  blitNearest(canvas, original, x - ox, y - oy, 1);
  return canvas;
}

export function readBattleOriginalPreviews(repository: string, templateId: string, clips: readonly string[]) {
  const id = originalTemplateId(templateId);
  const previews: Record<string, Buffer> = {};
  for (const clip of ["idle_forward", "release_forward"]) {
    if (!clips.includes(clip)) continue;
    const sample = readChecked(repository, join(repository, "reference", "art-samples", "animation", clip, `${id}.apng`), MAX_REFERENCE_BYTES);
    if (sample) previews[clip] = sample;
  }
  return previews;
}

export function readBattleDesignCardInputs(workspace: string, mod: string, sourcePage: string, originalSource?: string) {
  const pageJob = dirname(sourcePage);
  const original = originalSource ? modFile(workspace, mod, originalSource, ".png") : join(pageJob, "raw.png");
  const originalJob = dirname(original);
  const jobs = new Set([pageJob]);
  if (basename(original) === "raw.png" && dirname(originalJob) === join(mod, ".preview") && basename(originalJob).startsWith("battle-art-")) {
    jobs.add(originalJob);
  }
  let identity: Buffer | undefined;
  for (const job of jobs) {
    for (const name of PLAYER_REFERENCE_FILES) {
      identity = readChecked(workspace, join(job, name), MAX_REFERENCE_BYTES);
      if (identity) break;
    }
    if (identity) break;
  }
  const stat = checkedPath(workspace, original, "file");
  const raw = stat && stat.size <= MAX_REFERENCE_BYTES ? readChecked(workspace, original, MAX_REFERENCE_BYTES) : undefined;
  return { identity, raw };
}

interface BattleDesignCardOptions {
  name: string;
  lang?: "zh" | "en";
  suggestions?: readonly string[];
  originalName?: string;
  template: BattleTemplate;
  atlas: Buffer;
  originalSheet?: Buffer;
  manifest: BattleExportManifest;
  palette: readonly string[];
  identity?: Buffer;
  pages: readonly { page: number; reference: Buffer; processed: Buffer; raw?: Buffer }[];
  clipPreviews: Readonly<Record<string, Buffer>>;
  originalPreviews?: Readonly<Record<string, Buffer>>;
}

const clipLabels: Readonly<Record<string, readonly [string, string]>> = {
  idle_forward: ["待机", "Idle"],
  release_forward: ["释放", "Release"],
  cast_forward: ["蓄势", "Targeting"],
  dash_forward: ["移动", "Movement"],
  damage_forward: ["受击", "Hit"],
  mitigate_forward: ["减伤", "Mitigation"],
  dead_forward: ["倒地", "Fallen"],
};

export function escapeCardText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

// Keep the self-contained editor page small. References and generation results
// still retain their original files and dimensions in the preview directory.
export function inspectionPng(source: Buffer, limit: number): Buffer {
  if (source.length < 8 || source.readUInt32BE(0) !== 0x89504e47) return source;
  const size = readPngSize(source);
  const factor = limit / Math.max(size.width, size.height);
  if (factor >= 1) return source;
  const image = decodePng(source);
  const width = Math.max(1, Math.round(size.width * factor));
  const height = Math.max(1, Math.round(size.height * factor));
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y * image.height / height) * image.width;
    for (let x = 0; x < width; x++) {
      const at = 4 * (row + Math.floor(x * image.width / width));
      image.rgba.copy(rgba, 4 * (y * width + x), at, at + 4);
    }
  }
  return encodePng({ width, height, rgba });
}

export function renderBattleCardSuggestions(suggestions: readonly string[], lang: "zh" | "en"): string {
  const notes = suggestions.map((text) => text.trim()).filter(Boolean);
  return notes.length ? `<section class="suggestions"><h2>${lang === "zh" ? "修改建议" : "Suggested changes"}</h2>
<ol>${notes.map((note) => `<li>${escapeCardText(note)}</li>`).join("")}</ol></section>` : "";
}

export function renderBattleDesignCard({
  name, lang = "zh", suggestions = [], originalName, template, atlas, originalSheet,
  manifest, palette, identity, pages, clipPreviews, originalPreviews,
}: BattleDesignCardOptions): Buffer {
  const zh = lang === "zh";
  const tr = (cn: string, en: string) => zh ? cn : en;
  const image = (bytes: Buffer, alt: string) => `<img src="${imageUri(bytes)}" alt="${escapeCardText(alt)}">`;
  const figure = (bytes: Buffer, label: string) => `<figure>${image(bytes, label)}<figcaption>${escapeCardText(label)}</figcaption></figure>`;
  const generatedSheet = decodePng(atlas);
  const stockSheet = originalSheet ? decodePng(originalSheet) : undefined;
  const frameLabel = (index: number) => tr(`第 ${index + 1} 帧（索引 ${index}）`, `Frame ${index + 1} (index ${index})`);
  const index = manifest.release_register_frame;
  const stills = ([
    ["idle_forward", 0, 0, tr("待机首帧", "First idle frame")],
    ["release_forward", template.release_register_frame, index, tr("释放判定帧", "Release register frame")],
  ] as const).filter(([key]) => Object.hasOwn(manifest.clips, key)).map(([key, stockIndex, generatedIndex, title]) => {
    const generatedSlot = manifest.clips[key].frames[generatedIndex].slot;
    const generated = encodePng(cropPixels(generatedSheet, manifest.slots[generatedSlot].region));
    const stockSlot = template.slots[template.clips[key].frames[stockIndex].slot];
    const reference = pages.find(({ page }) => page === stockSlot.page)?.reference;
    const original = stockSheet ? encodePng(cropPixels(stockSheet, stockSlot.source_region))
      : reference ? encodePng(cropPixels(decodePng(reference), stockSlot.reference_crop)) : undefined;
    const stockLabel = stockSheet ? tr("原版", "Original") : tr("模板参考", "Template reference");
    const originalLabel = zh ? `${stockLabel} · ${frameLabel(stockIndex)}` : `${stockLabel} ${frameLabel(stockIndex).toLowerCase()}`;
    const generatedLabel = `${tr("生成", "Generated")} · ${frameLabel(generatedIndex)}`;
    const [width, height] = manifest.frame_size;
    return `<section class="clip"><h3>${title}</h3><div class="views stills" style="--frame-width:${width * 2}px;--frame-ratio:${width}/${height}">
${original ? figure(original, originalLabel) : ""}${figure(generated, generatedLabel)}</div></section>`;
  }).join("\n");
  const clipOrder = [...new Set([...Object.keys(clipLabels), ...Object.keys(manifest.clips)])];
  const durationFormat = new Intl.NumberFormat(lang, { maximumFractionDigits: 3 });
  const clips = clipOrder.filter((key) => Object.hasOwn(manifest.clips, key)).map((key) => {
    const clip = manifest.clips[key];
    const labels = Object.hasOwn(clipLabels, key) ? clipLabels[key] : [key, key];
    const label = tr(labels[0], labels[1]);
    const generated = clipPreviews[key];
    if (!Object.hasOwn(clipPreviews, key) || !generated) throw new Error(`Missing battle card playback for ${key}.`);
    const original = originalPreviews && Object.hasOwn(originalPreviews, key) ? originalPreviews[key] : undefined;
    const duration = durationFormat.format(clip.frames.reduce((sum, frame) => sum + frame.weight, 0) / clip.fps);
    const playback = clip.loop ? tr("循环", "Loop") : tr("播放一次", "Plays once");
    const frameCount = zh ? `${clip.frames.length} 帧` : `${clip.frames.length} ${clip.frames.length === 1 ? "frame" : "frames"}`;
    return `<section class="clip" data-clip="${escapeCardText(key)}"><h3>${escapeCardText(label)}</h3>
<p>${frameCount} · ${duration} ${tr("秒", "s")} · ${playback}</p>
<div class="views">${figure(generated, tr("生成动画", "Generated"))}${original ? figure(original, tr("原版动画", "Original")) : ""}</div></section>`;
  }).join("\n");
  const colors = normalizePalette(palette).map((color) => `<li><span style="background:${color}"></span><code>${color.toUpperCase()}</code></li>`).join("");
  const pageViews = pages.map(({ page, reference, processed, raw }) => `<section class="sheet"><h3>${tr(`第 ${page + 1} 页`, `Page ${page + 1}`)}</h3>
<div class="views">${figure(reference, tr("动作参考", "Pose reference"))}${raw ? figure(inspectionPng(raw, 576), tr("生成原图", "Source image")) : ""}${figure(processed, tr("处理后帧图", "Processed frames"))}</div></section>`).join("\n");
  const noteSection = renderBattleCardSuggestions(suggestions, lang);
  return Buffer.from(`<!doctype html>
<html lang="${zh ? "zh-CN" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeCardText(name)}</title>
<style>
body:has(> .battle-card){margin:0;background:#111827}
.battle-card{--ground:#111827;--panel:#1d2940;--frame:#405570;--accent:#87e4d6;--heading:#f4eddb;--text:#f7f3ee;--muted:#c7ccd8;max-width:74rem;margin:auto;padding:clamp(1rem,3vw,2.5rem);background:var(--ground);color:var(--text);font:16px/1.5 system-ui,sans-serif;box-sizing:border-box}
.battle-card *{box-sizing:border-box}.battle-card h1,.battle-card h2,.battle-card h3{color:var(--heading);margin:0 0 .4rem}.battle-card h1{font:650 clamp(1.9rem,4vw,3rem)/1.15 system-ui,sans-serif;overflow-wrap:anywhere}.battle-card h2{font:600 1.4rem/1.3 Georgia,serif}.battle-card h3{font-size:1rem}.battle-card p{margin:0 0 .75rem;color:var(--muted)}.battle-card strong{color:var(--accent)}
.battle-card .clips{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:.8rem}.battle-card .clip,.battle-card .sheet,.battle-card .appearance{background:var(--panel);border:1px solid var(--frame);padding:.8rem}.battle-card .group{margin-top:1.4rem}.battle-card .views{display:flex;flex-wrap:wrap;gap:.6rem}.battle-card .views figure{flex:1 1 7rem;min-width:0}.battle-card figure{margin:0}.battle-card figure img{display:block;width:100%;height:auto;background:#121c2e;image-rendering:pixelated;object-fit:contain}.battle-card figcaption{margin:.35rem 0 0;color:var(--muted);font-size:.875rem}.battle-card .clip img{height:clamp(7.5rem,16vw,10rem)}
.battle-card .stills{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.battle-card .stills img{width:min(100%,var(--frame-width));height:auto;aspect-ratio:var(--frame-ratio)}
.battle-card .appearance{display:flex;align-items:start;gap:1.25rem;flex-wrap:wrap}.battle-card .identity{width:8rem}.battle-card .identity img{background:var(--ground);image-rendering:auto}.battle-card .colors{display:flex;flex-wrap:wrap;gap:.6rem;list-style:none;padding:0;margin:0}.battle-card .colors span{display:block;height:1.2rem;border:1px solid var(--frame)}.battle-card .sheet{margin-top:.75rem}.battle-card .sheet img{aspect-ratio:1}.battle-card .sheet .views figure{flex-basis:12rem}
.battle-card .suggestions{margin:1.4rem 0;padding:1rem;background:#372b17;color:#fff0c5;border-left:4px solid #f4c561}.battle-card .suggestions h2{color:#ffdc85}.battle-card .suggestions ol{margin:.2rem 0 0;padding-left:1.5rem}.battle-card .suggestions li+li{margin-top:.3rem}.battle-card textarea{display:block;width:100%;margin-top:.4rem;padding:.55rem;border:1px solid var(--frame);background:var(--panel);color:var(--text);font:inherit}
</style></head><body>
<main class="battle-card">
<header><h1>${escapeCardText(name)}</h1>
${originalName ? `<p>${tr("原版模板", "Original template")} · ${escapeCardText(originalName)}</p>` : ""}
<p>${tr("释放判定帧", "Release register frame")} · <strong>${frameLabel(index)}</strong></p></header>
${stills ? `<section class="group"><h2>${tr("关键帧对比", "Key frame comparisons")}</h2><div class="clips">${stills}</div></section>` : ""}
<section class="group"><h2>${tr("战斗动画", "Battle animations")}</h2>
<p>${tr("刷新页面可重播单次动画。", "Reload the page to replay one-shot animations.")}</p><div class="clips">${clips}</div></section>
<section class="group appearance">
${identity ? `<div class="identity">${figure(inspectionPng(identity, 384), tr("角色形象参考", "Character identity reference"))}</div>` : ""}
<div><h2>${tr("角色色板", "Champion palette")}</h2><ul class="colors">${colors}</ul></div></section>
<section class="group"><h2>${tr("动作参考与帧图", "Pose references and frame sheets")}</h2>${pageViews}</section>
${noteSection}
<section class="group"><label for="battle-animation-feedback">${tr("动画反馈", "Animation feedback")}</label>
<textarea id="battle-animation-feedback" name="battle-animation-feedback" rows="4"></textarea></section>
</main></body></html>
`);
}
