import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { STATIC_ART_TYPES } from "../lib/static-art.ts";
import { runStaticArtTool, type StaticArtResult } from "../lib/static-art-tool.ts";

const actions = ["refs", "generate", "process", "check"] as const;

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
    case "MESHY_KEY_REQUIRED":
    case "MESHY_CONFIG_INVALID":
    case "TASK_REGION_MISMATCH":
      return "Configure Meshy for the selected site in app settings.";
    case "CREDIT_DECLINED":
      return "Confirm a new generation or process a local PNG.";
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

function render(result: StaticArtResult): string {
  const code = "code" in result ? result.code : undefined;
  const lines = [result.ok ? `PASS: ${result.action}` : `FAIL: ${code}`];
  if (result.action === "refs") {
    lines.push(`type: ${result.type}`, `size: ${result.spec.size.join("x")}`, `canvas: ${result.spec.canvas.join("x")}`);
    if (result.suggestedChromaKey) lines.push(`chromaKey: ${result.suggestedChromaKey}`);
    for (const ref of result.references) {
      lines.push(`reference: ${ref.id} | ${ref.path} | ${ref.size.join("x")} | scale=${ref.geometry.scale} crop=${ref.geometry.crop.join(",")}`);
    }
  } else {
    for (const field of ["path", "source", "raw", "preview", "comparison", "taskId", "reason"] as const) {
      if (field in result) {
        const value = (result as Record<string, unknown>)[field];
        if (typeof value === "string") lines.push(`${field}: ${value}`);
      }
    }
    if ("check" in result) {
      const c = result.check;
      lines.push(`size: ${c.size.join("x")}`, `alpha: ${JSON.stringify(c.alpha)}`);
      lines.push(`colors: ${c.colorCount} (${c.colors.join(", ")})`, `paletteMismatches: ${c.paletteMismatches}`);
      for (const error of c.errors) lines.push(`check: ${error}`);
      for (const observation of c.observations) lines.push(`observation: ${observation}`);
    }
    if ("rawReference" in result && result.rawReference) lines.push(`grain: ${JSON.stringify(result.rawReference)}`);
  }
  if (code) lines.push(`NEXT: ${next(code, "taskId" in result ? result.taskId : undefined)}`);
  return lines.join("\n");
}

export default function staticArt(pi: ExtensionAPI) {
  pi.registerTool({
    name: "generate_2d_asset",
    label: "Generate 2D Asset",
    description: "Generate static artwork with Meshy, resume a task, process a local PNG, check an asset, or list original references for an art slot.",
    parameters: Type.Object({
      action: Type.Union(actions.map(value => Type.Literal(value))),
      type: Type.Union(STATIC_ART_TYPES.map(value => Type.Literal(value))),
      modDir: Type.Optional(Type.String()),
      name: Type.Optional(Type.String()),
      prompt: Type.Optional(Type.String()),
      palette: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())])),
      source: Type.Optional(Type.String()),
      identity: Type.Optional(Type.String()),
      reference: Type.Optional(Type.String()),
      taskId: Type.Optional(Type.String()),
      size: Type.Optional(Type.Array(Type.Integer({ minimum: 1 }), { minItems: 2, maxItems: 2 })),
      crop: Type.Optional(Type.Array(Type.Integer({ minimum: 0 }), { minItems: 4, maxItems: 4 })),
      scale: Type.Optional(Type.Number({ minimum: 1 })),
      outline: Type.Optional(Type.String()),
      chromaKey: Type.Optional(Type.String()),
    }),
    async execute(_callId, params, signal, _update, ctx) {
      const result = await runStaticArtTool(pi, ctx, { ...params, size: pair(params.size), crop: rectangle(params.crop) }, signal, {
        title: "Use Meshy API credits?",
        message: "Generate this image with Meshy? This sends the prompt and reference images to the selected Meshy site and may use Meshy credits.",
      });
      return { content: [{ type: "text", text: render(result) }], details: result };
    },
  });
}
