import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  ART_REPOSITORY, MAX_METADATA_BYTES, checkedPath, imageUri, modFile, pathParts, portablePath, publish, readChecked, readRequired,
} from "../../.pi/lib/art-tool-files.ts";
import { decodePng, encodePng, readPngSize } from "../../.pi/lib/art-png.ts";
import { loadBattleCatalog } from "../../.pi/lib/battle-art.ts";
import {
  BATTLE_DESIGN_CARD, alignedBastionFrame, escapeCardText, inspectionPng, readBattleOriginalSheet, renderBattleCardSuggestions,
} from "../../.pi/lib/battle-design-card.ts";
import { SINGLE_BATTLE_CLIPS } from "../../.pi/lib/champion-battle-geometry.ts";
import { blitNearest, newImage, normalizePalette } from "../../.pi/lib/static-art.ts";

import { BATTLE_FRAME_SIZE, BATTLE_GROUND_ORIGIN } from "../../.pi/lib/champion-battle-geometry.ts";

const { values } = parseArgs({ options: {
  job: { type: "string", multiple: true },
  name: { type: "string" },
  lang: { type: "string", default: "zh" },
  suggestion: { type: "string", multiple: true, default: [] },
} });
if (!values.job?.length || !values.name?.trim() || !["zh", "en"].includes(values.lang)) {
  throw new Error("INVALID_BATTLE_REVIEW_OPTIONS");
}
const workspace = realpathSync(process.cwd());
const jobs = values.job.map((path) => {
  const parts = pathParts(path);
  if (parts.length !== 4 || parts[0] !== "your_mods" || parts[2] !== ".preview") {
    throw new Error("INVALID_BATTLE_REVIEW_JOBS");
  }
  const folder = join(workspace, ...parts);
  if (!checkedPath(workspace, folder, "directory")) throw new Error("INVALID_BATTLE_REVIEW_JOBS");
  return { folder, kind: parts[3].startsWith("static-pose-") ? "pose" :
    parts[3].startsWith("single-battle-frame-") ? "action" : undefined };
});
const latest = jobs.at(-1);
const mod = dirname(dirname(latest.folder));
const pose = latest.kind === "pose";
if (!latest.kind || jobs.some(({ folder, kind }) => dirname(dirname(folder)) !== mod || kind !== latest.kind) ||
  (pose && jobs.length !== 1)) throw new Error("INVALID_BATTLE_REVIEW_JOBS");

const localPng = (path) => readRequired(workspace, modFile(workspace, mod, path, ".png"));
const pngAt = (folder, file) => readRequired(workspace, join(folder, file));
const readReceipt = (folder, file) => readChecked(workspace, join(folder, file), MAX_METADATA_BYTES);
const requireSize = (png, width, height) => {
  const size = readPngSize(png);
  if (size.width !== width || size.height !== height) throw new Error("INVALID_BATTLE_REVIEW_IMAGE");
  return png;
};
function reviewFrame(png) {
  const size = readPngSize(png);
  if (size.width === 80 && size.height === 56) {
    const canvas = newImage(...BATTLE_FRAME_SIZE);
    blitNearest(canvas, decodePng(png), 0, BATTLE_FRAME_SIZE[1] - size.height, 1);
    return encodePng(canvas);
  }
  return requireSize(png, ...BATTLE_FRAME_SIZE);
}
const labels = {
  dash_forward: ["冲锋", "Charge"], mitigate_forward: ["防御", "Guard"],
  damage_forward: ["受击", "Hit"], dead_forward: ["倒地", "Fallen"],
};
const frames = new Map();
for (const { folder } of jobs) {
  const request = readReceipt(folder, "request.json");
  const localReceipt = pose ? undefined : readReceipt(folder, "process.json");
  if (Boolean(request) === Boolean(localReceipt)) throw new Error("INVALID_BATTLE_REVIEW_RECEIPT");
  const record = JSON.parse((request ?? localReceipt).toString("utf8"));
  const clip = pose ? "idle_forward" : record.clip;
  if ((!pose && !SINGLE_BATTLE_CLIPS.includes(clip)) || frames.has(clip)) throw new Error("INVALID_BATTLE_REVIEW_JOBS");
  const reference = pose ? record.references?.[1] : request ? record.references?.[0] : record.firstFrame;
  if (typeof reference !== "string" || !Array.isArray(record.palette)) throw new Error("INVALID_BATTLE_REVIEW_RECEIPT");
  const raw = localReceipt ? localPng(record.source) : pngAt(folder, "raw.png");
  frames.set(clip, {
    reference, palette: normalizePalette(record.palette), addedColors: record.addedColors ?? [],
    raw: requireSize(raw, 1200, 1020), finished: reviewFrame(pngAt(folder, "asset.png")),
  });
}
const { templates } = await loadBattleCatalog(ART_REPOSITORY);
const bastion = templates.bastion;
const ground = BATTLE_GROUND_ORIGIN;
const atlas = decodePng(readBattleOriginalSheet(ART_REPOSITORY, "bastion"));

function originalFrame(clip) {
  const [{ slot }] = bastion.clips[clip].frames;
  return encodePng(alignedBastionFrame(atlas, bastion, slot));
}

const zh = values.lang === "zh";
const tr = (cn, en) => zh ? cn : en;
const name = escapeCardText(values.name.trim());
const title = pose ? tr("起始帧确认", "Starting frame approval") : tr("单帧动作验收", "Single-frame action review");
const figure = (png, caption, sprite = false) => `<figure><div class="${sprite ? "sprite" : "image"}"><img src="${imageUri(png)}" alt="${escapeCardText(caption)}"></div><figcaption>${escapeCardText(caption)}</figcaption></figure>`;
const referenceTitle = pose ? tr("角色设计稿", "Approved concept") : tr("已确认的起始帧 · 1200 × 1020", "Approved starting frame · 1200 × 1020");
function swatches(colors) {
  return colors.map((hex) => `<li><span style="background:${hex}"></span><code>${hex.toUpperCase()}</code></li>`).join("");
}
function renderSetup(frame) {
  const reference = localPng(frame.reference);
  if (!pose) requireSize(reference, 1200, 1020);
  const colors = swatches(frame.palette);
  return `<section class="setup">${figure(inspectionPng(reference, 384), referenceTitle)}
<div><h2>${tr("角色色板", "Champion palette")}</h2><ul class="colors">${colors}</ul></div></section>`;
}
let previous;
const sections = (pose ? ["idle_forward"] : SINGLE_BATTLE_CLIPS).filter(clip => frames.has(clip)).map(clip => {
  const frame = frames.get(clip);
  const setup = previous?.reference === frame.reference && isDeepStrictEqual(previous.palette, frame.palette)
    ? "" : renderSetup(frame);
  previous = frame;
  const heading = pose ? tr("确认这一版起始帧", "Review this starting frame") : labels[clip][zh ? 0 : 1];
  const additional = frame.addedColors.length
    ? `<h3>${tr("动画新增颜色", "Additional clip colors")}</h3><ul class="colors">${swatches(normalizePalette(frame.addedColors))}</ul>`
    : "";
  return `${setup}<section class="action" data-clip="${clip}"><h2>${heading}</h2>${pose ? "" : `<p><code>${clip}</code></p>`}
<div class="views">${figure(inspectionPng(frame.raw, 480), tr("方舟原图 · 1200 × 1020", "Ark original · 1200 × 1020"))}
${figure(frame.finished, pose ? tr("unfake 预览 · 80 × 68", "unfake preview · 80 × 68") : tr("unfake 成品 · 80 × 68", "unfake frame · 80 × 68"), true)}
${figure(originalFrame(clip), tr("堡垒原版 · 同一地面原点", "Original Bastion · same ground origin"), true)}</div>${additional}</section>`;
}).join("\n");
const [groundX, groundY] = ground;
const html = `<!doctype html>
<html lang="${zh ? "zh-CN" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} · ${title}</title><style>
body:has(> .battle-review){margin:0;background:#111827}
.battle-review{max-width:68rem;margin:auto;padding:clamp(1rem,3vw,2.25rem);background:#111827;color:#f7f3ee;font:16px/1.5 system-ui,sans-serif}
.battle-review :is(h1,h2,p){margin:0 0 .5rem}.battle-review h1{font-size:clamp(1.7rem,3vw,2.35rem)}.battle-review h2{font-size:1.1rem}
.battle-review :is(figcaption,p){color:#c7ccd8}.battle-review :is(.setup,.action){margin:1rem 0;padding:1rem;background:#1d2940;border:1px solid #405570}
.battle-review .setup{display:grid;grid-template-columns:minmax(0,12rem) 1fr;gap:1rem}.battle-review .views{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.75rem;align-items:center}
.battle-review figure{margin:0}.battle-review img{display:block;width:100%;height:auto}.battle-review figcaption{margin-top:.35rem;font-size:.875rem}
.battle-review .sprite{width:min(100%,240px);background:linear-gradient(to bottom,transparent calc(${100*groundY/BATTLE_FRAME_SIZE[1]}% - .5px),#72939e ${100*groundY/BATTLE_FRAME_SIZE[1]}%,transparent calc(${100*groundY/BATTLE_FRAME_SIZE[1]}% + .5px)),linear-gradient(to right,transparent calc(${100*groundX/BATTLE_FRAME_SIZE[0]}% - .5px),#60818b ${100*groundX/BATTLE_FRAME_SIZE[0]}%,transparent calc(${100*groundX/BATTLE_FRAME_SIZE[0]}% + .5px)),#334951}
.battle-review .sprite img{image-rendering:pixelated}.battle-review .colors{display:flex;flex-wrap:wrap;gap:.55rem;list-style:none;padding:0;margin:0}
.battle-review .colors span{display:block;margin-bottom:.2rem;height:1.2rem;border:1px solid #829493}.battle-review .colors li{font-size:.85rem}
.battle-review .suggestions{margin:1.4rem 0;padding:1rem;background:#372b17;color:#fff0c5;border-left:4px solid #f4c561}.battle-review .suggestions h2{color:#ffdc85}.battle-review .suggestions ol{margin:.2rem 0 0;padding-left:1.5rem}.battle-review .suggestions li+li{margin-top:.3rem}
@media(max-width:35rem){.battle-review :is(.setup,.views){grid-template-columns:1fr}.battle-review :is(.sprite,.image){max-width:20rem}}
</style></head><body><main class="battle-review"><header><h1>${name}</h1><p>${title}</p></header>
${sections}
${renderBattleCardSuggestions(values.suggestion, values.lang)}
</main></body></html>\n`;
const output = join(latest.folder, BATTLE_DESIGN_CARD);
publish(workspace, output, Buffer.from(html));
console.log(portablePath(workspace, output));
