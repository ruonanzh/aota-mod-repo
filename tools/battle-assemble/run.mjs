import { createHash } from "node:crypto";
import { realpathSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  ART_REPOSITORY, MAX_METADATA_BYTES, MAX_REFERENCE_BYTES, jobPath, modFile, pathParts, portablePath,
  publish, readChecked, readRequired, reserveJob,
} from "../../.pi/lib/art-tool-files.ts";
import { battleTemplateFormat, loadBattleCatalog } from "../../.pi/lib/battle-art.ts";
import { exportChampionBattle } from "../../.pi/lib/battle-export.ts";
import {
  BATTLE_FRAME_SIZE, BATTLE_GROUND_ORIGIN, BATTLE_SINGLE_CLIPS, BATTLE_SOURCE_SIZE, BATTLE_SPRITE_OFFSET,
  BATTLE_VIDEO_CLIPS, isBattleVideoReleaseIndex, VIDEO_FRAME_COUNT,
} from "../../.pi/lib/champion-battle-geometry.ts";
import { resolveModDir } from "../../.pi/lib/mod-identity.ts";
import { normalizePalette } from "../../.pi/lib/static-art.ts";

const clipNames = [...BATTLE_VIDEO_CLIPS, ...BATTLE_SINGLE_CLIPS];
const optionForClip = (clip) => clip.replace(/_forward$/, "");
const clipOptions = clipNames.map(clip => `--${optionForClip(clip)} <job-directory>`).join(" ");
const usage = `Usage: node tools/battle-assemble/run.mjs --mod-dir your_mods/<mod> --template <native-template-id> ${clipOptions} --out <name> [--release-register-frame <0..${VIDEO_FRAME_COUNT - 1}>]`;
const { values } = parseArgs({ options: Object.fromEntries([
  "mod-dir", "template", "out", "release-register-frame", ...clipNames.map(optionForClip),
].map((name) => [name, { type: "string" }])) });

const workspace = realpathSync(process.cwd());
const readJson = (path) => {
  const bytes = readChecked(workspace, path, MAX_METADATA_BYTES);
  return bytes === undefined ? undefined : JSON.parse(bytes.toString("utf8"));
};
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n");

function readClip(mod, preview, clip) {
  const dir = modFile(workspace, mod, values[optionForClip(clip)]);
  const video = BATTLE_VIDEO_CLIPS.includes(clip);
  const prefix = video ? `battle-video-${clip}-` : "single-battle-frame-";
  if (dirname(dir) !== preview || !basename(dir).startsWith(prefix)) {
    throw new Error(`Expected a ${clip} job directory under the mod's .preview directory.`);
  }
  const processReceipt = readJson(join(dir, "process.json"));
  const receipt = processReceipt ?? (!video && readJson(join(dir, "request.json")));
  if (!receipt || receipt.clip !== clip) throw new Error(`Missing or mismatched ${clip} job receipt.`);

  const artifact = join(dir, video ? "atlas.png" : "asset.png");
  const size = BATTLE_SOURCE_SIZE.join("x");
  let firstFrame = receipt.firstFrame;
  if (video) {
    if (receipt.kind !== "battle-video" || receipt.version !== 1 ||
      receipt.atlas !== portablePath(workspace, artifact) ||
      !isDeepStrictEqual(receipt.frameSize, BATTLE_FRAME_SIZE) ||
      !isDeepStrictEqual(receipt.groundOrigin, BATTLE_GROUND_ORIGIN) ||
      !isDeepStrictEqual(receipt.spriteOffset, BATTLE_SPRITE_OFFSET)) {
      throw new Error(`Invalid ${clip} video geometry or artifact receipt.`);
    }
  } else if (processReceipt !== undefined) {
    if (receipt.action !== "process" || receipt.type !== "single_battle_frame") {
      throw new Error(`Invalid ${clip} single frame processing receipt.`);
    }
  } else {
    if (receipt.size !== size || !Array.isArray(receipt.references) || receipt.references.length !== 1) {
      throw new Error(`Invalid ${clip} single frame request receipt.`);
    }
    [firstFrame] = receipt.references;
  }

  const firstPath = modFile(workspace, mod, firstFrame, ".png");
  if (!Array.isArray(receipt.palette)) throw new Error(`Missing palette for ${clip}.`);
  return {
    clip, dir, video, receipt, artifact, firstPath,
    palette: normalizePalette(receipt.palette).sort(),
    bytes: readRequired(workspace, artifact),
  };
}

function releaseFrame(release) {
  const explicit = values["release-register-frame"];
  if (explicit !== undefined && /^(?:0|[1-9]\d*)$/.test(explicit)) {
    const frame = Number(explicit);
    if (isBattleVideoReleaseIndex(frame)) return frame;
  }
  if (explicit === undefined) {
    const reviewed = readJson(join(release.dir, "release-register.json"));
    if (reviewed !== undefined && (reviewed?.kind !== "battle-video-release-register" ||
      reviewed.version !== 1 || reviewed.clip !== release.clip)) {
      throw new Error("Invalid reviewed release register receipt.");
    }
    const frame = reviewed === undefined ? release.receipt.releaseRegisterFrame : reviewed.releaseRegisterFrame;
    if (isBattleVideoReleaseIndex(frame)) return frame;
  }
  throw new Error(`Supply a reviewed release register frame from 0 to ${VIDEO_FRAME_COUNT - 1}.`);
}

async function run() {
  if (!["mod-dir", "template", "out", ...clipNames.map(optionForClip)].every((key) => values[key])) throw new Error(usage);
  const modParts = pathParts(values["mod-dir"]);
  if (modParts.length !== 2 || modParts[0] !== "your_mods") throw new Error("Expected --mod-dir your_mods/<mod>.");
  const mod = resolveModDir(workspace, join(...modParts), true);
  const preview = join(mod, ".preview");
  const output = jobPath(workspace, mod, "champion-battle-", values.out);
  const inputs = clipNames.map((clip) => readClip(mod, preview, clip));
  const firstPath = inputs[0].firstPath;
  const firstFrameSha256 = createHash("sha256").update(readRequired(workspace, firstPath, MAX_REFERENCE_BYTES)).digest("hex");
  const palette = inputs[0].palette;
  for (const input of inputs) {
    if (input.firstPath !== firstPath) throw new Error(`${input.clip} uses a different approved first frame.`);
    const recordedHash = input.receipt.firstFrameSha256;
    if ((input.video || recordedHash !== undefined) && recordedHash !== firstFrameSha256) {
      throw new Error(`${input.clip}: the approved first frame has changed.`);
    }
    if (!isDeepStrictEqual(input.palette, palette)) throw new Error(`${input.clip} uses a different palette.`);
  }

  const release = inputs.find(({ clip }) => clip === "release_forward");
  const releaseRegisterFrame = releaseFrame(release);
  const template = values.template;
  const catalog = await loadBattleCatalog(ART_REPOSITORY, battleTemplateFormat(template));
  const result = exportChampionBattle({
    catalog, templateId: template, releaseRegisterFrame, palette,
    videos: Object.fromEntries(inputs.filter(({ video }) => video).map(({ clip, bytes, receipt }) => [clip, { atlas: bytes, fps: receipt.fps }])),
    singles: Object.fromEntries(inputs.filter(({ video }) => !video).map(({ clip, bytes }) => [clip, bytes])),
  });
  if (!reserveJob(workspace, output)) throw new Error("Output exists; choose a new assembly name.");
  try {
    publish(workspace, join(output, result.manifest.atlas), result.atlas);
    publish(workspace, join(output, "battle-animations.json"), json(result.manifest));
    publish(workspace, join(output, "battle-loader.gd"), Buffer.from(result.loader));
    for (const [clip, bytes] of Object.entries(result.clipPreviews)) {
      publish(workspace, join(output, `${clip}.apng`), bytes);
    }
    publish(workspace, join(output, "result.json"), json({
      kind: "champion-battle-assembly", version: 1, template,
      firstFrame: portablePath(workspace, firstPath), firstFrameSha256, palette, releaseRegisterFrame,
      sources: Object.fromEntries(inputs.map(({ clip, dir }) => [clip, portablePath(workspace, dir)])),
    }));
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    throw error;
  }
  console.log(portablePath(workspace, output));
}

try {
  await run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
