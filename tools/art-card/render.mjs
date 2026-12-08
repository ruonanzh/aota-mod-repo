// Build a portable review page from the actual files of a generated or processed icon.
import { readFile, writeFile, rename, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { mountScroll, clippedScrollPixels } from "../../.pi/lib/scroll-ui.ts";
import {
  mountZodiacMove,
  clippedZodiacMovePixels,
} from "../../.pi/lib/zodiac-move-ui.ts";
import { decodePng, readPngSize } from "../../.pi/lib/art-png.ts";
import {
  listStaticReferences,
  normalizePalette,
} from "../../.pi/lib/static-art.ts";
import {
  ART_REPOSITORY,
  checkedPath,
  modFile,
  pathParts,
  readChecked,
  readRequired,
} from "../../.pi/lib/art-tool-files.ts";

const { values } = parseArgs({
  options: {
    job: { type: "string" },
    name: { type: "string" },
    effect: { type: "string" },
    raw: { type: "string" },
    suggestion: { type: "string", multiple: true, default: [] },
    lang: { type: "string", default: "zh" },
    draft: { type: "boolean", default: false },
  },
});
if (
  !values.job ||
  !values.name ||
  !values.effect ||
  !["en", "zh"].includes(values.lang)
) {
  throw new Error(
    "Usage: node tools/art-card/render.mjs --job <preview_directory> --name <game_name> --effect <gameplay_effect> [--raw <source_png>] [--lang zh|en] [--suggestion <text>]... [--draft]",
  );
}
const root = process.cwd();
const parts = pathParts(values.job);
if (
  parts.length !== 4 ||
  parts[0] !== "your_mods" ||
  parts[2] !== ".preview" ||
  !parts[3].startsWith("static-art-")
) {
  throw new Error("Expected a static art job in the mod preview directory.");
}
const job = join(root, ...parts);
const mod = dirname(dirname(job));
if (!checkedPath(root, job, "directory"))
  throw new Error("Missing preview directory.");
const result = JSON.parse(
  readRequired(root, join(job, "result.json")).toString("utf8"),
);
const { type, reference, palette } = result.recipe;
const refs = await listStaticReferences(ART_REPOSITORY, type);
const ref = refs.find(
  (item) => item.id === reference || item.path === reference,
);
if (!ref)
  throw new Error(
    "Choose the original reference for this card when processing the icon.",
  );
const original =
  readChecked(root, join(job, "style.png")) ??
  (await readFile(join(ART_REPOSITORY, ref.path)));
const asset = readRequired(root, join(job, "asset.png"));
let raw = readChecked(root, join(job, "raw.png"));
if (!raw) {
  const source = values.raw ?? result.source;
  if (!values.raw && (!source || basename(source) !== "raw.png")) {
    throw new Error(
      "Use --raw to select the original generated PNG for a reprocessed image.",
    );
  }
  raw = readRequired(root, modFile(root, mod, source, ".png"));
}
const { width, height } = readPngSize(asset);
const zoom = width <= 24 ? 8 : 4;
const scrollIcon = type === "scroll" ? decodePng(asset) : undefined;
const showFinishedColors = ref.pool === "common" && palette === undefined;
const colors = showFinishedColors
  ? visibleColors(scrollIcon)
  : normalizePalette(palette);

function visibleColors({ rgba }) {
  const colors = new Set();
  for (let at = 0; at < rgba.length; at += 4) {
    if (rgba[at + 3] !== 0) colors.add("#" + rgba.toString("hex", at, at + 3));
  }
  return [...colors].sort();
}
const zh = values.lang === "zh";
const tr = (cn, en) => (zh ? cn : en);
const escape = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const suggestions = values.suggestion
  .map((text) => text.trim())
  .filter(Boolean);
const suggestionSection = suggestions.length
  ? `<section class="suggestions"><h2>${tr("修改建议", "Suggested changes")}</h2><ol>${suggestions.map((text) => `<li>${escape(text)}</li>`).join("")}</ol></section>`
  : "";
const img = (bytes, w, h, alt) =>
  `<img src="data:image/png;base64,${bytes.toString("base64")}" width="${w}" height="${h}" alt="${escape(alt)}">`;
const rawSize = readPngSize(raw);
const rawWidth = Math.min(224, rawSize.width);
function iconViews(bytes, title) {
  const { width: w, height: h } = readPngSize(bytes);
  const view = img(bytes, w, h, title);
  return `<section><h2>${escape(title)}</h2><div class="large">${img(bytes, w * zoom, h * zoom, title)}</div><p>${w} × ${h} · ${zoom}×</p>
  <div class="native"><span>${view}</span><span>${view}</span> 1×</div></section>`;
}
function scrollComparison() {
  if (!scrollIcon) return "";
  const mounted = iconViews(
    mountScroll(scrollIcon),
    tr("成品叠回原版卷轴", "Finished icon on the game Scroll"),
  );
  const mountedOriginal = iconViews(
    mountScroll(decodePng(original)),
    tr("游戏原版卷轴", "Original icon on the game Scroll"),
  );
  return `<div class="views">${mounted}${mountedOriginal}</div><p>${tr("成品被裁像素", "Clipped pixels in the finished icon")} · ${clippedScrollPixels(scrollIcon)}</p>`;
}
function zodiacMoveComparison() {
  if (type !== "zodiac_move") return "";
  const finished = decodePng(asset);
  const stock = decodePng(original);
  const mounted = iconViews(
    mountZodiacMove(finished),
    tr(
      "成品 · 星灵行动普通按钮",
      "Finished icon on the normal Zodiac Move button",
    ),
  );
  const mountedOriginal = iconViews(
    mountZodiacMove(stock),
    tr(
      "游戏原版 · 星灵行动普通按钮",
      "Original icon on the normal Zodiac Move button",
    ),
  );
  return `<div class="views">${mounted}${mountedOriginal}</div><p>${tr("被裁像素", "Clipped pixels")} · ${tr("成品", "Finished")} ${clippedZodiacMovePixels(finished)} · ${tr("原版", "Original")} ${clippedZodiacMovePixels(stock)}</p>`;
}
const paletteTitle = showFinishedColors
  ? tr("成品用色", "Colors in the finished icon")
  : type === "zodiac_move"
    ? tr("星灵色板", "Zodiac palette")
    : tr("角色色板", "Champion palette");
const content = `<!doctype html><html lang="${zh ? "zh-CN" : "en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(values.name)}</title><style>
*{box-sizing:border-box}body{font:16px/1.5 system-ui,sans-serif;color:#eae6d9;background:#242d31;margin:0;padding:24px}h1{font-size:28px;margin:0}h2{font-size:16px;margin:0 0 10px}p{margin:6px 0 16px}.views{display:flex;gap:28px;flex-wrap:wrap;border-block:1px solid #566268;padding:18px 0;margin:18px 0}.large{min-height:224px;display:flex;align-items:center;background:#39464b;justify-content:center}.large img,.native img{image-rendering:pixelated}.native{display:flex;align-items:center;gap:6px}.native span{display:grid;place-items:center;width:60px;height:60px;background:#ebe5d9}.native span+span{background:#253542}.palette{display:flex;flex-wrap:wrap;gap:8px}code{font-size:12px}.chip{display:block;height:18px;border:1px solid #93a0a4;margin-bottom:2px}
.suggestions{margin:18px 0;padding:12px 16px;background:#392f1d;color:#fff2d4;border-left:4px solid #edbb59}.suggestions h2{color:#ffd881}.suggestions ol{margin:0;padding-left:1.6em}.suggestions li+li{margin-top:5px}
</style>
<h1>${escape(values.name)}</h1><p>${tr("游戏效果", "Gameplay effect")} · ${escape(values.effect)}</p>
<div class="views"><section><h2>${tr("生成原图", "Generated source")}</h2><div class="large">${img(raw, rawWidth, Math.round((rawWidth * rawSize.height) / rawSize.width), "Generated source")}</div><p>${rawSize.width} × ${rawSize.height}</p></section>
${iconViews(asset, tr("成品", "Finished icon"))}${iconViews(original, tr("游戏原版 · ", "Original · ") + (zh ? ref.nameZh : ref.id))}</div>
${scrollComparison()}${zodiacMoveComparison()}${suggestionSection}<h2>${paletteTitle}</h2><div class="palette">${colors.map((c) => `<code><span class="chip" style="background:${c}"></span>${c.toUpperCase()}</code>`).join("")}</div></html>`;
const output = join(
  job,
  values.draft ? "design-card.draft.modpage.html" : "design-card.modpage.html",
);
checkedPath(root, output, "file");
const temporary = join(job, `card-${randomUUID()}.tmp`);
await writeFile(temporary, content, { encoding: "utf8", flag: "wx" });
try {
  await rename(temporary, output);
} finally {
  await unlink(temporary).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}
console.log(join(values.job, basename(output)));
