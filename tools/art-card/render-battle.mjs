import { randomUUID } from "node:crypto";
import { realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  ART_REPOSITORY, checkedPath, MAX_METADATA_BYTES, modFile, pathParts, portablePath, readRequired,
} from "../../.pi/lib/art-tool-files.ts";
import { battleTemplateFormat, loadBattleCatalog, loadBattlePage, markBattleReleaseFrame } from "../../.pi/lib/battle-art.ts";
import { decodePng } from "../../.pi/lib/art-png.ts";
import {
  BATTLE_DESIGN_CARD, readBattleDesignCardInputs, readBattleOriginalPreviews, readBattleOriginalSheet, renderBattleDesignCard,
} from "../../.pi/lib/battle-design-card.ts";
import { exportBattle } from "../../.pi/lib/battle-export.ts";
import { normalizePalette } from "../../.pi/lib/static-art.ts";

const { values } = parseArgs({
  options: {
    job: { type: "string" },
    name: { type: "string" },
    lang: { type: "string", default: "zh" },
    suggestion: { type: "string", multiple: true, default: [] },
  },
});
if (!values.job || !values.name?.trim() || !["zh", "en"].includes(values.lang)) {
  throw new Error("Usage: node tools/art-card/render-battle.mjs --job <preview_directory> --name <champion_name> [--lang zh|en] [--suggestion <text>]...");
}

const workspace = realpathSync(process.cwd());
const parts = pathParts(values.job);
if (parts.length !== 4 || parts[0] !== "your_mods" || parts[2] !== ".preview" || !parts[3].startsWith("battle-art-")) {
  throw new Error("Expected a battle assembly job in the mod preview directory.");
}
const job = join(workspace, ...parts);
const mod = dirname(dirname(job));
const readJson = (directory, file) => JSON.parse(readRequired(workspace, join(directory, file), MAX_METADATA_BYTES).toString("utf8"));
const result = readJson(job, "result.json");
if (result.kind !== "battle-assembly" || typeof result.template !== "string" || !Array.isArray(result.sources)) {
  throw new Error("Expected a completed battle assembly job.");
}

const templateId = result.template;
const format = battleTemplateFormat(templateId);
const catalog = await loadBattleCatalog(ART_REPOSITORY, format);
if (!Object.hasOwn(catalog.templates, templateId)) throw new Error("Invalid battle template.");
const template = catalog.templates[templateId];
const manifest = readJson(job, "battle-animations.json");
if (manifest.template !== templateId || manifest.atlas !== "battle-atlas.png") throw new Error("Battle assembly manifest does not match the job.");
const pages = new Map();
let palette;
let identity;
for (const path of result.sources) {
  const source = modFile(workspace, mod, path, ".png");
  const pageJob = dirname(source);
  if (basename(source) !== "page.png" || dirname(pageJob) !== dirname(job) || !basename(pageJob).startsWith("battle-art-")) {
    throw new Error("Expected a processed battle page in the mod preview directory.");
  }
  const metadata = readJson(pageJob, "result.json");
  if (metadata.kind !== "battle-page" || metadata.template !== templateId || pages.has(metadata.page)) {
    throw new Error("Invalid or duplicate processed battle page metadata.");
  }
  const colors = normalizePalette(metadata.palette).sort();
  if (palette && !isDeepStrictEqual(colors, palette)) throw new Error("Processed battle pages must share a palette.");
  palette ??= colors;
  const page = await loadBattlePage(ART_REPOSITORY, templateId, metadata.page, catalog);
  const reference = format === "4x4" ? markBattleReleaseFrame(page, manifest.release_register_frame) : page.png;
  const art = readBattleDesignCardInputs(workspace, mod, source, metadata.source);
  identity ??= art.identity;
  pages.set(metadata.page, { page: metadata.page, reference, raw: art.raw, processed: readRequired(workspace, source) });
}

const clips = Object.keys(manifest.clips);
const exported = exportBattle({
  catalog, templateId, pages: new Map([...pages].map(([page, art]) => [page, art.processed])),
  clips, previewClip: manifest.preview_clip, releaseRegisterFrame: manifest.release_register_frame, includeClipPreviews: true,
});
const savedAtlas = decodePng(readRequired(workspace, join(job, manifest.atlas)));
const reconstructed = decodePng(exported.atlas);
if (!isDeepStrictEqual(exported.manifest, manifest) || savedAtlas.width !== reconstructed.width ||
  savedAtlas.height !== reconstructed.height || !savedAtlas.rgba.equals(reconstructed.rgba)) {
  throw new Error("Battle assembly no longer matches its processed pages.");
}

const card = renderBattleDesignCard({
  name: values.name.trim(), lang: values.lang, suggestions: values.suggestion,
  originalName: values.lang === "zh" ? template.name_zh : templateId.replace(/_4x4$/, "").replace(/^./, (character) => character.toUpperCase()),
  template, atlas: exported.atlas, originalSheet: readBattleOriginalSheet(ART_REPOSITORY, templateId),
  manifest, palette, identity, pages: manifest.pages.map((page) => pages.get(page)), clipPreviews: exported.clipPreviews,
  originalPreviews: readBattleOriginalPreviews(ART_REPOSITORY, templateId, clips),
});
const output = join(job, BATTLE_DESIGN_CARD);
checkedPath(workspace, output, "file");
const temporary = join(job, `card-${randomUUID()}.tmp`);
writeFileSync(temporary, card, { flag: "wx", flush: true });
try {
  renameSync(temporary, output);
} finally {
  rmSync(temporary, { force: true });
}
console.log(portablePath(workspace, output));
