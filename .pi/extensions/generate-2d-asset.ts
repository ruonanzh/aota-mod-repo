import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerIconChatDelivery } from "../lib/icon-chat-delivery.ts";
import { Type } from "typebox";
import { runConceptArtTool } from "../lib/concept-art-tool.ts";
import { STATIC_ART_TYPES } from "../lib/static-art.ts";
import { runStaticArtTool, type StaticArtResult } from "../lib/static-art-tool.ts";

import { runBattleArtTool, type BattleArtResult } from "../lib/battle-art-tool.ts";
import {
  checkSingleBattleFrame, checkStaticPose, runSingleBattleFrameTool, runStaticPoseTool, SINGLE_BATTLE_CLIPS,
  type SingleBattleFrameCheckResult, type SingleBattleFrameResult, type StaticPoseCheckResult, type StaticPoseResult,
} from "../lib/static-pose-tool.ts";

const actions = ["refs", "generate", "process", "check", "assemble"] as const;
const consentDialog = {
  title: "Use Meshy API credits?",
  message: "Generate this image with Meshy? This sends the prompt and reference images to the selected Meshy site and may use Meshy credits.",
};

const staticPoseDialog = {
  title: "Use Ark generation credits?",
  message: "Generate one static battle pose with Ark? This sends the prompt and two reference images to the selected Ark site and may incur a charge.",
};

const singleBattleFrameDialog = {
  title: "Use Ark generation credits?",
  message: "Generate one battle frame with Ark? This sends the prompt and one reference image to the selected Ark site and may incur a charge.",
};

function renderPoseCheck(result: StaticPoseCheckResult | SingleBattleFrameCheckResult): string {
  const { size, alpha, paletteMismatches, bounds, issues } = result.check;
  const lines = [result.ok ? "PASS: check" : "FAIL: CHECK_FAILED", `type: ${result.type}`];
  if (result.type === "single_battle_frame") lines.push(`clip: ${result.clip}`);
  lines.push(`source: ${result.source}`, `size: ${size.join("x")}`, `alpha: ${JSON.stringify(alpha)}`,
    `paletteMismatches: ${paletteMismatches}`, `groundOrigin: ${JSON.stringify(result.groundOrigin)}`,
    `bounds: ${JSON.stringify(bounds)}`);
  if (!result.ok) {
    const messages: Record<string, string> = {
      size: "The pose must be 80x56 pixels.",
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
    lines.push("Starting frame for player approval. The raw field identifies the 1200x1020 PNG before unfake.",
      `raw: ${result.raw}`,
      "Game-size pose: this 80x56 PNG shows the unfake result. Use its path as source for check.",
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
    `preview: ${result.preview}`, `firstFrame: ${result.firstFrame}`, `receipt: ${result.receipt}`, `size: ${result.size.join("x")}`);
  return lines.join("\n");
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
    case "STATIC_POSE_CROP_CLIPS":
    case "BATTLE_FRAME_CROP_CLIPS":
      lines.push("The fixed top crop would remove visible artwork.");
      nextStep = "Show the full-resolution original to the player before generating another version.";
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

function next(code: string, taskId?: string) {
  switch (code) {
    case "BATTLE_CONCEPT_REQUIRED":
      return "Pass the approved champion concept as playerRef.";
    case "MESHY_KEY_REQUIRED":
    case "MESHY_CONFIG_INVALID":
    case "TASK_REGION_MISMATCH":
      return "Configure Meshy for the selected site in app settings.";
    case "CREDIT_DECLINED":
      return "Tell the player what happened. Wait for the player to request another generation.";
    case "OUTPUT_EXISTS":
    case "OUTPUT_CONFLICT":
      return "Choose a new preview name.";
    case "CHECK_FAILED":
    case "PROCESS_FAILED":
      return "Check the input image, palette, and reported dimensions.";
    case "MISSING_TASK_RECEIPT":
    case "OUTPUT_BUSY":
      return "Inspect the existing preview and task receipt before retrying.";
    case "TASK_FAILED":
      return "Inspect the Meshy task before submitting another generation.";
    default:
      return taskId ? "Resume the recorded Meshy task with the same name." : "Inspect the existing preview and task receipt before retrying.";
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
    for (const field of ["path", "source", "raw", "preview", "comparison", "palettePath", "taskId", "reason"] as const) {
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
  if (code) {
    const instruction = next(code, "taskId" in result ? result.taskId : undefined);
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
  const fields = code === "CREDIT_DECLINED" ? ["reason"] as const : [
    "template", "page", "frameSize", "groundOrigin", "reference", "references", "requiredPages", "clips",
    "clipDetails", "role", "attackStyle", "motion", "releaseRegisterFrame", "slots", "path", "metadata", "manifest", "loader", "raw", "sourceSize", "preview", "designCard",
    "reason", "taskId", "missingPages", "check",
  ] as const;
  for (const field of fields) {
    if (!(field in result)) continue;
    const value = (result as Record<string, unknown>)[field];
    if (value !== undefined) lines.push(`${field}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  }
  if (!result.ok) {
    const instruction = "missingPages" in result && result.missingPages?.length
      ? "Supply the required processed pages for the selected clips."
      : next(code ?? "CHECK_FAILED", "taskId" in result ? result.taskId : undefined);
    lines.push(`NEXT: ${instruction}`);
  }
  return lines.join("\n");
}

export default function artTool(pi: ExtensionAPI) {
  const trackIcon = registerIconChatDelivery(pi);
  pi.registerTool({
    name: "generate_2d_asset",
    label: "Generate 2D Asset",
    description: "Generate concepts, static artwork, static battle poses, single battle frames and battle pages. For static_pose, the tool automatically sends the 1200x1020 Bastion idle reference as image 1 and the approved concept from playerRef as image 2. Include <palette_colors> once in the prompt for substitution from palette. For static_pose, raw identifies the 1200x1020 PNG before unfake. Once the player approves that version, use it as the approved starting frame. The tool crops the top 180 pixels and returns the 80x56 unfake result in path. If the crop would cut visible artwork, it returns a failure with raw for review. Use path as source for check with the approved palette. The preview field contains the game-size comparison. For single_battle_frame, select a game clip and generate one frame with Ark. The tool sends firstFrame as the only image reference and sends prompt as supplied. The palette applies to local processing. The tool keys out magenta and checks the top 180 pixels before cropping. On success, raw is the full-resolution action PNG and path is the 80x56 unfake result. The preview shows the action and starting frame at the same scale and ground origin. Use process to process an existing 1200x1020 action PNG without an Ark request. Use check with the 80x56 PNG as source to check size, alpha and palette. For a two-sheet battle generation, provide the approved champion concept as playerRef and pass its palette. The tool sends the action template, palette swatch and champion concept in that order. For a champion concept, styleRef selects an original portrait for pixel scale and shading. For a Zodiac concept, styleRef selects an original Zodiac portrait. Optional playerRef supplies the player reference image. For Zodiac Moves, the tool sends the enlarged original icon, palette swatch and game clip mask. The tool trims connected or separated regions of an oversized flat base. If fewer than 200 of 300 blue frame pixels remain visible, the tool clears all pixels outside the round trim mask. For Upgrades, the tool sends the enlarged original icon and palette swatch. For champion Scrolls, the tool sends the enlarged champion icon, palette swatch and game clip mask. For common Scrolls, the tool sends the enlarged common icon and game clip mask. List references, resume Meshy tasks, process or check assets, and assemble clips and previews.",
    parameters: Type.Object({
      action: Type.Union(actions.map(value => Type.Literal(value))),
      type: Type.Union([...STATIC_ART_TYPES.map(value => Type.Literal(value)), Type.Literal("battle"), Type.Literal("static_pose"), Type.Literal("single_battle_frame"), Type.Literal("concept"), Type.Literal("zodiac_concept")]),
      template: Type.Optional(Type.String()),
      page: Type.Optional(Type.Integer({ minimum: 0 })),
      releaseRegisterFrame: Type.Optional(Type.Integer({ minimum: 0, description: "Optional zero-based release frame for a two-sheet battle. If omitted, use the template's release frame." })),
      sources: Type.Optional(Type.Array(Type.String())),
      clips: Type.Optional(Type.Array(Type.String())),
      clip: Type.Optional(Type.Union(SINGLE_BATTLE_CLIPS.map(value => Type.Literal(value)), { description: "For single_battle_frame, select dash_forward, mitigate_forward, damage_forward or dead_forward." })),
      firstFrame: Type.Optional(Type.String({ description: "For single_battle_frame generate or process, pass the approved starting frame. Use the exact workspace-relative path returned in raw by static_pose." })),
      modDir: Type.Optional(Type.String()),
      name: Type.Optional(Type.String()),
      prompt: Type.Optional(Type.String()),
      palette: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())], { description: "For static poses, single battle frames and champion Scrolls, pass the approved champion palette. For common Scrolls, omit palette." })),
      source: Type.Optional(Type.String()),
      styleRef: Type.Optional(Type.String({ description: "For a champion concept, use the original champion ID. For a Zodiac concept, use the original ID from zodiac_portrait references." })),
      playerRef: Type.Optional(Type.String({ description: "Workspace-relative path to a JPG, JPEG, PNG or WebP player reference. Each image sent to Meshy must be at most 20 MB, at least 32 pixels wide and at least 32 pixels high. Copy chat attachments into the .preview/ directory of the bound mod first. For a static pose, pass the approved champion concept here. Omit playerRef for Upgrades, Scrolls and Zodiac Moves." })),
      reference: Type.Optional(Type.String({ description: "For Scrolls, choose an original from the same pool. The reference selects the champion or common workflow." })),
      taskId: Type.Optional(Type.String()),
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
      if (params.type === "single_battle_frame") {
        const clip = SINGLE_BATTLE_CLIPS.find(value => value === params.clip);
        if (!clip) throw new Error("INVALID_BATTLE_FRAME_CLIP");
        const unsupported = [params.template, params.page, params.sources, params.clips, params.releaseRegisterFrame,
          params.playerRef, params.reference, params.styleRef, params.taskId, params.size, params.crop, params.scale, params.outline, params.chromaKey];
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
        const result = await runSingleBattleFrameTool(pi, ctx, { ...params, action, clip }, signal, singleBattleFrameDialog);
        return { content: [{ type: "text", text: renderSingleBattleFrame(result) }], details: result };
      }
      if (params.clip !== undefined || params.firstFrame !== undefined) throw new Error("INVALID_BATTLE_FRAME_OPTIONS");
      if (params.type === "concept" || params.type === "zodiac_concept") {
        const unsupported = [params.template, params.page, params.sources, params.clips, params.source, params.releaseRegisterFrame,
          params.reference, params.palette, params.size, params.crop, params.scale, params.outline, params.chromaKey];
        if (params.action !== "generate" || unsupported.some(value => value !== undefined)) {
          throw new Error("INVALID_CONCEPT_OPTIONS");
        }
        const result = await runConceptArtTool(pi, ctx, params, signal, consentDialog);
        return { content: [{ type: "text", text: render(result) }], details: result };
      }
      if (params.type === "static_pose") {
        const unsupported = [params.template, params.page, params.sources, params.clips, params.releaseRegisterFrame,
          params.reference, params.styleRef, params.taskId, params.size, params.crop, params.scale, params.outline, params.chromaKey];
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
        const result = await runStaticPoseTool(pi, ctx, params, signal, staticPoseDialog);
        return { content: [{ type: "text", text: renderStaticPose(result) }], details: result };
      }
      if (params.type === "battle") {
        if ([params.crop, params.size, params.scale, params.outline, params.reference, params.styleRef].some(value => value !== undefined)) {
          throw new Error("INVALID_BATTLE_OPTIONS");
        }
        const result = await runBattleArtTool(pi, ctx, { ...params, type: params.type }, signal, consentDialog);
        return { content: [{ type: "text", text: renderBattle(result) }], details: result };
      }
      if (params.action === "assemble" || [params.template, params.page, params.sources, params.clips, params.styleRef, params.releaseRegisterFrame].some(value => value !== undefined)) {
        throw new Error("INVALID_STATIC_OPTIONS");
      }
      const result = await runStaticArtTool(pi, ctx, {
        ...params, type: params.type, action: params.action, size: pair(params.size), crop: rectangle(params.crop),
      }, signal, consentDialog);
      if ("path" in result && (result.type === "scroll" || result.type === "upgrade" || result.type === "champion_move" || result.type === "zodiac_move")) {
        trackIcon(ctx, result.path);
      }
      return { content: [{ type: "text", text: render(result) }], details: result };
    },
  });
}
