import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerIconChatDelivery } from "../lib/icon-chat-delivery.ts";
import { Type } from "typebox";
import type { AssetPurposeTranslations, ConsentDialog } from "../lib/asset-confirmation.ts";
import { runConceptArtTool } from "../lib/concept-art-tool.ts";
import { STATIC_ART_TYPES } from "../lib/static-art.ts";
import { runStaticArtTool, type StaticArtResult } from "../lib/static-art-tool.ts";

import { runBattleVideoTool, type BattleVideoResult } from "../lib/battle-video-tool.ts";
import { runBattleArtTool, type BattleArtResult } from "../lib/battle-art-tool.ts";
import {
  checkSingleBattleFrame, checkStaticPose, runSingleBattleFrameTool, runStaticPoseTool,
  type SingleBattleFrameCheckResult, type SingleBattleFrameResult, type StaticPoseCheckResult, type StaticPoseResult,
} from "../lib/static-pose-tool.ts";

import {
  BATTLE_FRAME_SIZE, BATTLE_SOURCE_SIZE, BATTLE_VIDEO_ATLAS_SIZE, SINGLE_BATTLE_CLIPS, VIDEO_CLIPS, VIDEO_FRAME_COUNT,
  isBattleVideoReleaseIndex,
} from "../lib/champion-battle-geometry.ts";

const actions = ["refs", "generate", "process", "check", "assemble"] as const;
const artTypes = [...STATIC_ART_TYPES, "battle", "static_pose", "single_battle_frame", "battle_video", "concept", "zodiac_concept"] as const;
type ArtType = (typeof artTypes)[number];

const arkPurposes = {
  concept: {
    "en-US": "Generate champion concept art",
    "zh-CN": "生成勇士概念图",
    "zh-TW": "產生勇士概念圖",
  },
  champion_portrait: {
    "en-US": "Generate a champion portrait",
    "zh-CN": "生成勇士立绘",
    "zh-TW": "產生勇士立繪",
  },
  champion_face: {
    "en-US": "Generate a champion avatar",
    "zh-CN": "生成勇士头像",
    "zh-TW": "產生勇士頭像",
  },
  champion_symbol: {
    "en-US": "Generate a champion symbol",
    "zh-CN": "生成勇士标识",
    "zh-TW": "產生勇士標誌",
  },
  champion_move: {
    "en-US": "Generate a champion move icon",
    "zh-CN": "生成勇士行动图标",
    "zh-TW": "產生勇士行動圖示",
  },
  upgrade: {
    "en-US": "Generate a champion upgrade icon",
    "zh-CN": "生成勇士升级图标",
    "zh-TW": "產生勇士升級圖示",
  },
  scroll: {
    "en-US": "Generate a scroll icon",
    "zh-CN": "生成卷轴图标",
    "zh-TW": "產生卷軸圖示",
  },
  zodiac_concept: {
    "en-US": "Generate Zodiac concept art",
    "zh-CN": "生成星灵概念图",
    "zh-TW": "產生星靈概念圖",
  },
  zodiac_portrait: {
    "en-US": "Generate a Zodiac portrait",
    "zh-CN": "生成星灵立绘",
    "zh-TW": "產生星靈立繪",
  },
  zodiac_symbol: {
    "en-US": "Generate a Zodiac symbol",
    "zh-CN": "生成星灵标识",
    "zh-TW": "產生星靈標誌",
  },
  zodiac_move: {
    "en-US": "Generate a Zodiac move icon",
    "zh-CN": "生成星灵行动图标",
    "zh-TW": "產生星靈行動圖示",
  },
  static_pose: {
    "en-US": "Generate a battle starting frame",
    "zh-CN": "生成战斗起始帧",
    "zh-TW": "產生戰鬥起始影格",
  },
  single_battle_frame: {
    "en-US": "Generate a single battle action frame",
    "zh-CN": "生成单帧战斗动作",
    "zh-TW": "產生單格戰鬥動作",
  },
  battle: {
    "en-US": "Generate a battle sprite sheet page",
    "zh-CN": "生成一页战斗动画帧",
    "zh-TW": "產生一頁戰鬥動畫影格",
  },
  battle_video: {
    "en-US": "Generate a battle animation video",
    "zh-CN": "生成战斗动画视频",
    "zh-TW": "產生戰鬥動畫影片",
  },
} satisfies Record<ArtType, AssetPurposeTranslations>;

const battleFrameSize = BATTLE_FRAME_SIZE.join("x");
const battleSourceSize = BATTLE_SOURCE_SIZE.join("x");
const battleVideoAtlasSize = BATTLE_VIDEO_ATLAS_SIZE.join("x");
const clipChoices = (clips: readonly string[]) => `${clips.slice(0, -1).join(", ")} or ${clips.at(-1)}`;
const singleClipChoices = clipChoices(SINGLE_BATTLE_CLIPS);
const videoClipChoices = clipChoices(VIDEO_CLIPS);

const consentDialog = {
  title: "Use Ark generation credits?",
  message: "Generate one image with Ark? This sends the prompt and any reference images to the selected Ark site and may incur a charge.",
};

const staticPoseDialog = {
  title: "Use Ark generation credits?",
  message: "Generate one static battle pose with Ark? This sends the prompt and two reference images to the selected Ark site and may incur a charge.",
};

const singleBattleFrameDialog = {
  title: "Use Ark generation credits?",
  message: "Generate one battle frame with Ark? This sends the prompt and one reference image to the selected Ark site and may incur a charge.",
};

const battleVideoDialog = {
  title: "Use Ark generation credits?",
  message: "Generate one battle video with Ark? This sends the prompt and the approved starting frame in both image roles and may incur a charge.",
};

const battleConsentDialogs: Partial<Record<ArtType, ConsentDialog>> = {
  static_pose: staticPoseDialog,
  single_battle_frame: singleBattleFrameDialog,
  battle_video: battleVideoDialog,
};

function arkConsentDialog(type: ArtType): ConsentDialog {
  return {
    ...(battleConsentDialogs[type] ?? consentDialog),
    purposeByLanguage: arkPurposes[type],
  };
}

function renderVideo(result: BattleVideoResult): string {
  const lines = [result.ok ? `PASS: ${result.action}` : `FAIL: ${result.code}`, "type: battle_video", `clip: ${result.clip}`];
  for (const key of ["taskId", "raw", "path", "preview", "gif", "receipt", "request", "firstFrame", "frames", "sampledFrames", "tailFrame", "tailCheck", "releaseRegisterFrame", "check"] as const) {
    if (!Object.hasOwn(result, key)) continue;
    const value = (result as Record<string, unknown>)[key];
    if (value !== undefined) lines.push(`${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  }
  if (result.ok && "atlas" in result) lines.push(`addedColors: ${JSON.stringify(result.addedColors ?? [])}`);
  if (!result.ok) {
    if (isArkConsentFailure(result.code)) return renderPoseFailure(lines, result);
    lines.push(result.code === "VIDEO_DECODER_REQUIRED"
      ? "NEXT: Update the AOTA workspace or make ffmpeg and ffprobe available to Pi Desktop, then retry."
      : "NEXT: Review the saved job and the reported error before submitting another task.");
  }
  return lines.join("\n");
}

function renderPoseCheck(result: StaticPoseCheckResult | SingleBattleFrameCheckResult): string {
  const { size, alpha, paletteMismatches, bounds, issues } = result.check;
  const lines = [result.ok ? "PASS: check" : "FAIL: CHECK_FAILED", `type: ${result.type}`];
  if (result.type === "single_battle_frame") lines.push(`clip: ${result.clip}`);
  lines.push(`source: ${result.source}`, `size: ${size.join("x")}`, `alpha: ${JSON.stringify(alpha)}`,
    `paletteMismatches: ${paletteMismatches}`, `groundOrigin: ${JSON.stringify(result.groundOrigin)}`,
    `bounds: ${JSON.stringify(bounds)}`);
  if (!result.ok) {
    const messages: Record<string, string> = {
      size: `The pose must be ${battleFrameSize} pixels.`,
      empty: "The pose has no visible pixels.",
      background: "The pose needs a transparent background.",
      partial_alpha: "The pose has partially transparent pixels.",
      palette: "Some visible pixels use colors outside the approved palette.",
    };
    for (const issue of issues) lines.push(`check: ${messages[issue]}`);
    lines.push("NEXT: Review the failed checks and show the player the pose before making changes.");
  }
  return lines.join("\n");
}

function renderStaticPose(result: StaticPoseResult): string {
  const lines = [result.ok ? "PASS: generate" : `FAIL: ${result.code}`, "type: static_pose"];
  if (result.ok) {
    lines.push(`Starting frame for player approval. The raw field identifies the ${battleSourceSize} PNG before unfake.`,
      `raw: ${result.raw}`,
      `Game-size pose: this ${battleFrameSize} PNG shows the unfake result. Use its path as source for check.`,
      `path: ${result.path}`,
      "Comparison preview: the game-size pose beside the original game sprite.",
      `preview: ${result.preview}`,
      `reference: ${result.reference}`, `receipt: ${result.receipt}`, `size: ${result.size.join("x")}`);
    return lines.join("\n");
  }
  return renderPoseFailure(lines, result);
}

function renderSingleBattleFrame(result: SingleBattleFrameResult): string {
  const lines = [result.ok ? `PASS: ${result.action}` : `FAIL: ${result.code}`,
    "type: single_battle_frame", `clip: ${result.clip}`];
  if (!result.ok) return renderPoseFailure(lines, result);
  lines.push("Full-resolution action PNG before unfake.", `raw: ${result.raw}`,
    "Game-size action PNG. Use this path as source for check.", `path: ${result.path}`,
    "Comparison preview. The action is on the left and the approved starting frame is on the right.",
    `addedColors: ${JSON.stringify(result.addedColors)}`,
    `preview: ${result.preview}`, `firstFrame: ${result.firstFrame}`, `receipt: ${result.receipt}`, `size: ${result.size.join("x")}`);
  return lines.join("\n");
}

function isArkConsentFailure(code: string | undefined): code is "ARK_GENERATION_CANCELLED_BY_PLAYER" | "ARK_GENERATION_NOT_CONFIRMED" {
  return code === "ARK_GENERATION_CANCELLED_BY_PLAYER" || code === "ARK_GENERATION_NOT_CONFIRMED";
}

function renderPoseFailure(lines: string[], result: { code: string; raw?: string }): string {
  if (result.raw) lines.push(`raw: ${result.raw}`);
  let nextStep: string;
  switch (result.code) {
    case "ARK_GENERATION_CANCELLED_BY_PLAYER":
      lines.push("The player cancelled generation. No request was submitted to Ark and no generation credits were charged.");
      nextStep = "Tell the player they cancelled generation and were not charged. Wait for a new request.";
      break;
    case "ARK_GENERATION_NOT_CONFIRMED":
      lines.push("Generation was not confirmed. No request was submitted to Ark and no generation credits were charged.");
      nextStep = "Report that confirmation was not received. Wait for a new request.";
      break;
    case "ARK_KEY_REQUIRED":
    case "ARK_CONFIG_INVALID":
      nextStep = "Check the Ark site and API key in app settings.";
      break;
    case "STATIC_POSE_SIZE_MISMATCH":
    case "BATTLE_FRAME_SIZE_MISMATCH":
    case "CHECK_FAILED":
    case "PROCESS_FAILED":
      nextStep = "Inspect the original image and show the player the issue before generating another version.";
      break;
    default:
      nextStep = "Inspect the preview directory and any saved request before generating another version.";
  }
  lines.push(`NEXT: ${nextStep}`);
  return lines.join("\n");
}

function pair(value?: number[]): [number, number] | undefined {
  if (!value) return undefined;
  if (value.length !== 2) throw new Error("INVALID_SIZE");
  return [value[0], value[1]];
}

function rectangle(value?: number[]): [number, number, number, number] | undefined {
  if (!value) return undefined;
  if (value.length !== 4) throw new Error("INVALID_CROP");
  return [value[0], value[1], value[2], value[3]];
}

function next(code: string) {
  switch (code) {
    case "BATTLE_CONCEPT_REQUIRED":
      return "Pass the approved champion concept as playerRef.";
    case "ARK_KEY_REQUIRED":
    case "ARK_CONFIG_INVALID":
      return "Check the Ark site and API key in app settings.";
    case "ARK_IMAGE_SIZE_MISMATCH":
      return "Inspect the saved PNG and its dimensions before requesting another version.";
    case "OUTPUT_EXISTS":
    case "OUTPUT_CONFLICT":
      return "Choose a new preview name.";
    case "CHECK_FAILED":
    case "PROCESS_FAILED":
      return "Check the input image, palette, and reported dimensions.";
    default:
      return "Inspect the existing preview and saved request before retrying.";
  }
}

function render(result: StaticArtResult | Awaited<ReturnType<typeof runConceptArtTool>>): string {
  const code = "code" in result ? result.code : undefined;
  const lines = [result.ok ? `PASS: ${result.action}` : `FAIL: ${code}`];
  if (result.action === "refs") {
    lines.push(`type: ${result.type}`, `size: ${result.spec.size.join("x")}`, `canvas: ${result.spec.canvas.join("x")}`);
    if (result.suggestedChromaKey) lines.push(`chromaKey: ${result.suggestedChromaKey}`);
    for (const ref of result.references) {
      const pool = ref.pool ? ` pool=${ref.pool}` : "";
      lines.push(`reference: ${ref.id} | ${ref.path} | ${ref.size.join("x")} | scale=${ref.geometry.scale} crop=${ref.geometry.crop.join(",")}${pool}`);
    }
  } else {
    for (const field of ["path", "source", "raw", "preview", "comparison", "palettePath", "reason"] as const) {
      if (field in result) {
        const value = (result as Record<string, unknown>)[field];
        if (typeof value === "string") lines.push(`${field}: ${value}`);
      }
    }
    if ("check" in result) {
      const c = result.check;
      lines.push(`size: ${c.size.join("x")}`, `alpha: ${JSON.stringify(c.alpha)}`);
      lines.push(`colors: ${c.colorCount} (${c.colors.join(", ")})`, `paletteMismatches: ${c.paletteMismatches}`);
      if ("clippedPixels" in c && typeof c.clippedPixels === "number") {
        lines.push(`clippedPixels: ${c.clippedPixels}`);
      }
      if (typeof c.highlightCoveredPixels === "number") lines.push(`highlightCoveredPixels: ${c.highlightCoveredPixels}`);
      if ("trimmedBasePixels" in result && typeof result.trimmedBasePixels === "number") {
        lines.push(`trimmedBasePixels: ${result.trimmedBasePixels}`);
      }
      if ("hardTrimmedPixels" in result && typeof result.hardTrimmedPixels === "number") {
        lines.push(`hardTrimmedPixels: ${result.hardTrimmedPixels}`);
        if (result.hardTrimmedPixels > 0) {
          lines.push("observation: The round trim cleared pixels outside the mask. Some subject or decoration pixels may be missing.");
        }
      }
      for (const error of c.errors) lines.push(`check: ${error}`);
      for (const observation of c.observations) lines.push(`observation: ${observation}`);
    }
    if ("rawReference" in result && result.rawReference) lines.push(`grain: ${JSON.stringify(result.rawReference)}`);
  }
  if (isArkConsentFailure(code)) return renderPoseFailure(lines, { code });
  if (code) {
    const instruction = next(code);
    lines.push(`NEXT: ${instruction}`);
  }
  return lines.join("\n");
}

function renderBattle(result: BattleArtResult): string {
  const code = "code" in result ? result.code : undefined;
  const lines = [result.ok ? `PASS: ${result.action}` : `FAIL: ${code ?? "CHECK_FAILED"}`];
  if (result.action === "refs" && "templates" in result && result.templates) {
    for (const t of result.templates) {
      lines.push(`template: ${t.id} | ${t.frameSize.join("x")} | pages=${t.pageCount} | register=${t.releaseRegisterFrame}`);
      if (t.role && t.attackStyle) {
        lines.push(`role: ${t.role} | attack: ${t.attackStyle} | motion: ${t.motion.join(", ")} | clips: ${JSON.stringify(t.actionFrames)}`);
      }
    }
  }
  if (result.action === "refs") {
    lines.push(`defaultByMotion: ${JSON.stringify(result.defaultByMotion)}`);
    for (const [name, clip] of Object.entries(result.clipDetails ?? {})) {
      const seconds = clip.frames.reduce((sum, frame) => sum + frame.weight, 0) / clip.fps;
      lines.push(`clip: ${name} | frames=${clip.frames.length} fps=${clip.fps} loop=${clip.loop} seconds=${Number(seconds.toFixed(6))}`);
    }
  }
  if (isArkConsentFailure(code)) return renderPoseFailure(lines, { code });
  const fields = [
    "template", "page", "frameSize", "groundOrigin", "reference", "references", "requiredPages", "clips",
    "clipDetails", "role", "attackStyle", "motion", "releaseRegisterFrame", "slots", "path", "metadata", "manifest", "loader", "raw", "sourceSize", "preview", "designCard",
    "reason", "missingPages", "check",
  ] as const;
  for (const field of fields) {
    if (!(field in result)) continue;
    const value = (result as Record<string, unknown>)[field];
    if (value !== undefined) lines.push(`${field}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  }
  if (!result.ok) {
    const instruction = "missingPages" in result && result.missingPages?.length
      ? "Supply the required processed pages for the selected clips."
      : next(code ?? "CHECK_FAILED");
    lines.push(`NEXT: ${instruction}`);
  }
  return lines.join("\n");
}

export default function artTool(pi: ExtensionAPI) {
  const trackIcon = registerIconChatDelivery(pi);
  pi.registerTool({
    name: "generate_2d_asset",
    label: "Generate 2D Asset",
    description: `Use Ark to generate concepts, static artwork, static battle poses, single battle frames and battle pages. For static_pose, use generate or check. The tool automatically sends the ${battleSourceSize} Bastion idle reference as image 1 and the approved concept from playerRef as image 2. Include <palette_colors> once in the prompt for substitution from palette. For static_pose, raw identifies the ${battleSourceSize} PNG before unfake. Once the player approves that version, use it as the approved starting frame. The tool keeps the full canvas and returns the ${battleFrameSize} unfake result in path. Use path as source for check with the approved palette. The preview field contains the game-size comparison. For single_battle_frame, select a game clip and generate one frame with Ark. The tool sends firstFrame as the only image reference and sends prompt as supplied. The palette applies to local processing. The tool keys out magenta across the full ${battleSourceSize} canvas. On success, raw is the full-resolution action PNG and path is the ${battleFrameSize} unfake result. The preview shows the action and starting frame at the same scale and ground origin. Use process to process an existing ${battleSourceSize} action PNG without an Ark request. Use check with the ${battleFrameSize} PNG as source to check size, alpha and palette. For battle_video, generate one ${videoClipChoices} clip with Ark. The tool uses bundled FFmpeg and ffprobe on Apple Silicon macOS and Windows x64. Send the approved ${battleSourceSize} starting frame as both first_frame and last_frame. The tool saves the source video, ${VIDEO_FRAME_COUNT} ${battleFrameSize} frames, a ${battleVideoAtlasSize} atlas and an animated preview. Use process with a source MP4 for offline extraction. Use check with the saved job name to resume a submitted task. For a two-sheet battle generation, provide the approved champion concept as playerRef and pass its palette. The tool sends the action template, palette swatch and champion concept in that order. For a champion concept, styleRef selects an original portrait for pixel scale and shading. For a Zodiac concept, styleRef selects an original Zodiac portrait. Optional playerRef supplies the player reference image. For Zodiac Moves, the tool sends the enlarged original icon, palette swatch and game clip mask. The tool trims connected or separated regions of an oversized flat base. If fewer than 200 of 300 blue frame pixels remain visible, the tool clears all pixels outside the round trim mask. For Upgrades, the tool sends the enlarged original icon and palette swatch. For champion Scrolls, the tool sends the enlarged champion icon, palette swatch and game clip mask. For common Scrolls, the tool sends the enlarged common icon and game clip mask. Ark image generation returns a PNG in the same call. List references, process or check assets, and assemble clips and previews.`,
    parameters: Type.Object({
      action: Type.Union(actions.map(value => Type.Literal(value))),
      type: Type.Union(artTypes.map(value => Type.Literal(value))),
      template: Type.Optional(Type.String()),
      page: Type.Optional(Type.Integer({ minimum: 0 })),
      releaseRegisterFrame: Type.Optional(Type.Integer({ minimum: 0, description: `Zero-based release frame. For two-sheet battles, the template supplies the default. For battle_video, use a reviewed index from 0 through ${VIDEO_FRAME_COUNT - 1} for release_forward.` })),
      sources: Type.Optional(Type.Array(Type.String())),
      clips: Type.Optional(Type.Array(Type.String())),
      clip: Type.Optional(Type.Union([...SINGLE_BATTLE_CLIPS, ...VIDEO_CLIPS].map(value => Type.Literal(value)), { description: `For single_battle_frame, select ${singleClipChoices}. For battle_video, select ${videoClipChoices}.` })),
      firstFrame: Type.Optional(Type.String({ description: "For single_battle_frame or battle_video generation and local processing, pass the approved starting frame. Use the exact workspace-relative path returned in raw by static_pose." })),
      modDir: Type.Optional(Type.String()),
      name: Type.Optional(Type.String()),
      prompt: Type.Optional(Type.String()),
      palette: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())], { description: "For static poses, single battle frames, battle videos and champion Scrolls, pass the approved champion palette. Single battle frames and battle videos automatically add up to four colors per action. For common Scrolls, omit palette." })),
      source: Type.Optional(Type.String()),
      styleRef: Type.Optional(Type.String({ description: "For a champion concept, use the original champion ID. For a Zodiac concept, use the original ID from zodiac_portrait references." })),
      playerRef: Type.Optional(Type.String({ description: "Workspace-relative path to a JPG, JPEG, PNG or WebP player reference. The file must be at most 20 MB. Its width and height must each be at least 32 pixels. Copy chat attachments into the .preview/ directory of the bound mod first. For a static pose, pass the approved champion concept here. Omit playerRef for Upgrades, Scrolls and Zodiac Moves." })),
      reference: Type.Optional(Type.String({ description: "For Scrolls, choose an original from the same pool. The reference selects the champion or common workflow." })),
      taskId: Type.Optional(Type.String({ description: "For battle_video checks, use the saved Ark task ID to check the job." })),
      size: Type.Optional(Type.Array(Type.Integer({ minimum: 1 }), { minItems: 2, maxItems: 2 })),
      crop: Type.Optional(Type.Array(Type.Integer({ minimum: 0 }), { minItems: 4, maxItems: 4 })),
      scale: Type.Optional(Type.Number({ minimum: 1 })),
      outline: Type.Optional(Type.String()),
      chromaKey: Type.Optional(Type.String()),
    }),
    async execute(_callId, input, signal, _update, ctx) {
      // Pi preserves extra arguments from older callers. Keep the old key out of the published schema.
      const { identity, ...fields } = input as typeof input & { identity?: unknown };
      if (identity !== undefined && (typeof identity !== "string" ||
        (fields.playerRef !== undefined && fields.playerRef !== identity))) {
        throw new Error("INVALID_PLAYER_REF");
      }
      const params = { ...fields, playerRef: fields.playerRef ?? identity };
      const dialog = arkConsentDialog(params.type);
      if (params.taskId !== undefined && params.type !== "battle_video") {
        throw new Error("INVALID_TASK_ID: Use taskId only for Ark battle video checks.");
      }
      if (params.type === "battle_video") {
        const clip = VIDEO_CLIPS.find(value => value === params.clip);
        if (!clip) throw new Error("INVALID_BATTLE_VIDEO_CLIP");
        const { action, releaseRegisterFrame } = params;
        const unsupported = [params.template, params.page, params.sources, params.clips, params.playerRef, params.reference,
          params.styleRef, params.size, params.crop, params.scale, params.outline, params.chromaKey];
        if (unsupported.some(value => value !== undefined) || (action !== "generate" && action !== "process" && action !== "check") ||
          (action !== "generate" && params.prompt !== undefined) || (action === "generate" && params.source !== undefined) ||
          (action === "check" && params.firstFrame !== undefined) ||
          (releaseRegisterFrame !== undefined && (action !== "process" || clip !== "release_forward" ||
            !isBattleVideoReleaseIndex(releaseRegisterFrame)))) {
          throw new Error("INVALID_BATTLE_VIDEO_OPTIONS");
        }
        const result = await runBattleVideoTool(pi, ctx, { ...params, clip, action }, signal, dialog);
        return { content: [{ type: "text", text: renderVideo(result) }], details: result };
      }
      if (params.type === "single_battle_frame") {
        const clip = SINGLE_BATTLE_CLIPS.find(value => value === params.clip);
        if (!clip) throw new Error("INVALID_BATTLE_FRAME_CLIP");
        const unsupported = [params.template, params.page, params.sources, params.clips, params.releaseRegisterFrame,
          params.playerRef, params.reference, params.styleRef, params.size, params.crop, params.scale, params.outline, params.chromaKey];
        if (unsupported.some(value => value !== undefined)) throw new Error("INVALID_BATTLE_FRAME_OPTIONS");
        if (params.action === "check") {
          if ([params.firstFrame, params.name, params.prompt].some(value => value !== undefined)) {
            throw new Error("INVALID_BATTLE_FRAME_OPTIONS");
          }
          const result = await checkSingleBattleFrame(ctx, { ...params, clip });
          return { content: [{ type: "text", text: renderPoseCheck(result) }], details: result };
        }
        const { action } = params;
        if ((action !== "generate" && action !== "process") ||
          (action === "generate" && params.source !== undefined) || (action === "process" && params.prompt !== undefined)) {
          throw new Error("INVALID_BATTLE_FRAME_OPTIONS");
        }
        const result = await runSingleBattleFrameTool(pi, ctx, { ...params, action, clip }, signal, dialog);
        return { content: [{ type: "text", text: renderSingleBattleFrame(result) }], details: result };
      }
      if (params.clip !== undefined || params.firstFrame !== undefined) throw new Error("INVALID_BATTLE_FRAME_OPTIONS");
      if (params.type === "concept" || params.type === "zodiac_concept") {
        const unsupported = [params.template, params.page, params.sources, params.clips, params.source, params.releaseRegisterFrame,
          params.reference, params.palette, params.size, params.crop, params.scale, params.outline, params.chromaKey];
        if (params.action !== "generate" || unsupported.some(value => value !== undefined)) {
          throw new Error("INVALID_CONCEPT_OPTIONS");
        }
        const result = await runConceptArtTool(pi, ctx, params, signal, dialog);
        return { content: [{ type: "text", text: render(result) }], details: result };
      }
      if (params.type === "static_pose") {
        const unsupported = [params.template, params.page, params.sources, params.clips, params.releaseRegisterFrame,
          params.reference, params.styleRef, params.size, params.crop, params.scale, params.outline, params.chromaKey];
        if (params.action === "check") {
          if ([...unsupported, params.playerRef, params.prompt, params.name].some(value => value !== undefined)) {
            throw new Error("INVALID_STATIC_POSE_OPTIONS");
          }
          const result = await checkStaticPose(ctx, params);
          return { content: [{ type: "text", text: renderPoseCheck(result) }], details: result };
        }
        if (params.action !== "generate" || params.source !== undefined || unsupported.some(value => value !== undefined)) {
          throw new Error("INVALID_STATIC_POSE_OPTIONS");
        }
        const result = await runStaticPoseTool(pi, ctx, params, signal, dialog);
        return { content: [{ type: "text", text: renderStaticPose(result) }], details: result };
      }
      if (params.type === "battle") {
        if ([params.crop, params.size, params.scale, params.outline, params.reference, params.styleRef].some(value => value !== undefined)) {
          throw new Error("INVALID_BATTLE_OPTIONS");
        }
        const result = await runBattleArtTool(pi, ctx, { ...params, type: params.type }, signal, dialog);
        return { content: [{ type: "text", text: renderBattle(result) }], details: result };
      }
      if (params.action === "assemble" || [params.template, params.page, params.sources, params.clips, params.styleRef, params.releaseRegisterFrame].some(value => value !== undefined)) {
        throw new Error("INVALID_STATIC_OPTIONS");
      }
      const result = await runStaticArtTool(pi, ctx, {
        ...params, type: params.type, action: params.action, size: pair(params.size), crop: rectangle(params.crop),
      }, signal, dialog);
      if ("path" in result && (result.type === "scroll" || result.type === "upgrade" || result.type === "champion_move" || result.type === "zodiac_move")) {
        trackIcon(ctx, result.path);
      }
      return { content: [{ type: "text", text: render(result) }], details: result };
    },
  });
}
