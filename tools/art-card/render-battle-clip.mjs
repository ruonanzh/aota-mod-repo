import { realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { ART_REPOSITORY, MAX_METADATA_BYTES, checkedPath, imageUri, modFile, pathParts, portablePath, publish, readChecked, readRequired } from "../../.pi/lib/art-tool-files.ts";
import { decodePng, encodeApng, readPngSize } from "../../.pi/lib/art-png.ts";
import { loadBattleCatalog } from "../../.pi/lib/battle-art.ts";
import { alignedBastionFrame, BATTLE_DESIGN_CARD, escapeCardText, inspectionPng, readBattleOriginalSheet, renderBattleCardSuggestions } from "../../.pi/lib/battle-design-card.ts";
import { BATTLE_FRAME_SIZE, BATTLE_GROUND_ORIGIN, VIDEO_CLIPS, VIDEO_FRAME_COUNT, isBattleVideoReleaseIndex } from "../../.pi/lib/champion-battle-geometry.ts";
import { normalizePalette } from "../../.pi/lib/static-art.ts";

const { values } = parseArgs({ options: {
  job: { type: "string" }, name: { type: "string" }, lang: { type: "string", default: "zh" },
  suggestion: { type: "string", multiple: true, default: [] },
} });
if (!values.job || !values.name?.trim() || !["zh", "en"].includes(values.lang)) throw new Error("INVALID_BATTLE_REVIEW_OPTIONS");
const workspace = realpathSync(process.cwd());
const parts = pathParts(values.job);
if (parts.length !== 4 || parts[0] !== "your_mods" || parts[2] !== ".preview" || !parts[3].startsWith("battle-video-")) {
  throw new Error("INVALID_BATTLE_REVIEW_JOBS");
}
const job = join(workspace, ...parts);
const mod = dirname(dirname(job));
const record = JSON.parse(readRequired(workspace, join(job, "process.json"), MAX_METADATA_BYTES).toString("utf8"));
const labels = {idle_forward: ["待机", "Idle"], cast_forward: ["蓄势", "Cast"], release_forward: ["出招", "Release"]};
const clip = record.clip;
if (record.kind !== "battle-video" || !VIDEO_CLIPS.includes(clip) || !Array.isArray(record.frames) || record.frames.length !== VIDEO_FRAME_COUNT ||
    !Number.isSafeInteger(record.fps) || record.fps <= 0 || record.playbackSeconds !== record.frames.length / record.fps ||
    !Array.isArray(record.sampledFrames) || record.sampledFrames.length !== VIDEO_FRAME_COUNT || !record.sampledFrames.every(Number.isInteger)) {
  throw new Error("INVALID_BATTLE_REVIEW_RECEIPT");
}
function outputBytes(path, filename) {
  const full = modFile(workspace, mod, path);
  if (dirname(full) !== job || basename(full) !== filename) throw new Error("INVALID_BATTLE_REVIEW_RECEIPT");
  return readRequired(workspace, full);
}
const zh = values.lang === "zh";
const tr = (cn, en) => zh ? cn : en;
const markBytes = readChecked(workspace, join(job, "release-register.json"), MAX_METADATA_BYTES);
const mark = markBytes && JSON.parse(markBytes.toString("utf8"));
if (mark && (clip !== "release_forward" || mark.clip !== clip || !isBattleVideoReleaseIndex(mark.releaseRegisterFrame))) {
  throw new Error("INVALID_RELEASE_REGISTER_FRAME");
}
const request = readChecked(workspace, join(job, "request.json"), MAX_METADATA_BYTES);
const prompt = request && JSON.parse(request.toString("utf8")).content?.find(part => part.type === "text")?.text;
const name = escapeCardText(values.name.trim());
const title = zh ? labels[clip][0] : labels[clip][1];
const catalog = await loadBattleCatalog(ART_REPOSITORY);
const bastion = catalog.templates.bastion;
const sheet = decodePng(readBattleOriginalSheet(ART_REPOSITORY, "bastion"));
const sequence = bastion.clips[clip].frames;
const total = sequence.reduce((sum, f) => sum + f.weight, 0);
const stock = encodeApng(sequence.map(({ slot, weight }) => ({
  image: alignedBastionFrame(sheet, bastion, slot),
  delay: [record.frames.length * weight, record.fps * total],
})), true);
const playbackLabel = tr(`${record.playbackSeconds} 秒回放`, `${record.playbackSeconds}-second playback`);
const figure = (png, text, attr = "") => `<figure ${attr}><div class="sprite"><img src="${imageUri(png)}" alt="${escapeCardText(text)}"></div><figcaption>${escapeCardText(text)}</figcaption></figure>`;
const tiles = record.frames.map((path,i) => {
  const bytes = outputBytes(path,`frame-${String(i+1).padStart(2,"0")}.png`);
  const {width,height} = readPngSize(bytes);
  if (width !== BATTLE_FRAME_SIZE[0] || height !== BATTLE_FRAME_SIZE[1]) throw new Error("INVALID_BATTLE_REVIEW_IMAGE");
  const cue = mark?.releaseRegisterFrame === i ? tr(" · 出招登记", " · Release cue") : "";
  const label = tr(`第 ${i+1} 帧 · 索引 ${i} · 视频帧 ${record.sampledFrames[i]}`, `Frame ${i+1} · index ${i} · source ${record.sampledFrames[i]}`);
  return figure(bytes,label+cue,`data-export-frame="${i}"`);
}).join("\n");
const preview = outputBytes(record.preview,"preview.apng");
const pose = readChecked(workspace, join(job, "first-frame.png")) ??
  readRequired(workspace, modFile(workspace, mod, record.firstFrame, ".png"));
const swatches = colors => normalizePalette(colors).map(color=>`<li><i style="background:${color}"></i>${color.toUpperCase()}</li>`).join("");
const additional = record.addedColors?.length
  ? `<section><h2>${tr("动画新增颜色", "Additional clip colors")}</h2><ul>${swatches(record.addedColors)}</ul></section>`
  : "";
const raw = modFile(workspace,mod,record.raw,".mp4");
const size = checkedPath(workspace,raw,"file")?.size;
if (!size) throw new Error("INVALID_BATTLE_REVIEW_RECEIPT");
const [w,h] = BATTLE_FRAME_SIZE;
const [gx,gy] = BATTLE_GROUND_ORIGIN;
const makePage = video => `<!doctype html><html lang="${zh?"zh-CN":"en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name} · ${title}</title>
<style>
.clip-review{box-sizing:border-box;max-width:68rem;margin:auto;padding:1.5rem;background:#202e34;color:#f4eadb;font:16px/1.5 system-ui,sans-serif}.clip-review section,.clip-review details{margin:1rem 0;padding:1rem;background:#2a3b42}.clip-review h1,.clip-review h2{margin:0 0 .5rem}.clip-review h2{font-size:1.15rem}.clip-review .pair,.clip-review .strip{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}.clip-review .strip{grid-template-columns:repeat(4,minmax(0,1fr))}.clip-review figure{margin:0}.clip-review .sprite{max-width:320px;background:#4a626a linear-gradient(to bottom,transparent calc(${100*gy/h}% - .5px),#91afb1 ${100*gy/h}%,transparent calc(${100*gy/h}% + .5px))}.clip-review img{display:block;width:100%;image-rendering:pixelated}.clip-review figcaption{color:#c5d8d6}.clip-review video{width:min(100%,480px)}.clip-review .pose{width:min(100%,240px)}.clip-review ul{display:flex;flex-wrap:wrap;list-style:none;gap:.6rem;padding:0}.clip-review i{display:block;height:1.2rem;border:1px solid #708891}.clip-review .suggestions{background:#372b17;border-left:4px solid #f4c561}.clip-review pre{white-space:pre-wrap}@media(max-width:35rem){.clip-review .strip{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style><main class="clip-review"><h1>${name} · ${title}</h1><code>${clip}</code><section><h2>${tr("游戏尺寸对比","Game-size comparison")}</h2><p>${w} × ${h} · (${gx}, ${gy}) · ${playbackLabel}</p><div class="pair">${figure(stock,tr("堡垒原版（等时对照）","Original Bastion (matched duration)"))}${figure(preview,values.name.trim())}</div></section><section><h2>${tr("固定抽取的八帧","Eight sampled frames")}</h2><div class="strip">${tiles}</div></section><details><summary>${tr("方舟原视频和起始帧","Ark source video and starting frame")}</summary>${video}<img class="pose" src="${imageUri(inspectionPng(pose,384))}" alt="${tr("已确认的起始帧","Approved starting frame")}">${prompt?`<pre>${escapeCardText(prompt)}</pre>`:""}</details><section><h2>${tr("角色色板","Champion palette")}</h2><ul>${swatches(record.palette)}</ul></section>${additional}${renderBattleCardSuggestions(values.suggestion,values.lang)}</main></html>`;
const fallback = `<p><code>${escapeCardText(record.raw)}</code></p>`;
let html = makePage(fallback);
const editorLimit = 20 * 1024 * 1024;
if (Buffer.byteLength(html) + 4 * Math.ceil(size/3) + 128 <= editorLimit) {
  html = makePage(`<video controls muted preload="metadata" src="data:video/mp4;base64,${readRequired(workspace,raw).toString("base64")}"></video>`);
}
const output = join(job,BATTLE_DESIGN_CARD);
publish(workspace, output, Buffer.from(html), "replace");
console.log(portablePath(workspace,output));
