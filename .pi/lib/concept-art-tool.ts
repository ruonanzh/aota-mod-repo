import { realpathSync } from "node:fs";
import { join } from "node:path";
import {
  ART_REPOSITORY, findBoundMod, jobPath, MAX_METADATA_BYTES, MAX_REFERENCE_BYTES, readPlayerReference, readChecked,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import {
  readGenerationReceipt, runPaidArtJob, type ArtJobFailure, type ConsentDialog, type GenerationReceipt,
} from "./paid-art-job.ts";
import { getStaticSpec, listStaticReferences, prepareStaticReference } from "./static-art.ts";

interface ConceptArtParams {
  type?: "concept" | "zodiac_concept";
  modDir?: string;
  name?: string;
  prompt?: string;
  playerRef?: string;
  styleRef?: string;
  taskId?: string;
}

type ConceptType = NonNullable<ConceptArtParams["type"]>;
type ConceptReceipt = GenerationReceipt & { type: ConceptType; styleRef?: string };
type ConceptResult = { action: "generate"; type: ConceptType } & (
  | { ok: true; path: string; taskId?: string }
  | ({ ok: false } & ArtJobFailure)
);

export async function runConceptArtTool(
  pi: ArtSettingsSource, ctx: ArtToolContext, params: ConceptArtParams, signal: AbortSignal | undefined, dialog: ConsentDialog,
): Promise<ConceptResult> {
  const { type = "concept", taskId, prompt, playerRef, styleRef } = params;
  if (!params.modDir) throw new Error("INVALID_MOD_DIR");
  if (taskId !== undefined && (prompt !== undefined || playerRef !== undefined || styleRef !== undefined)) throw new Error("INVALID_RESUME_OPTIONS");

  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  const job = jobPath(workspace, mod, "concept-art-", params.name);
  return runPaidArtJob<ConceptReceipt, ConceptResult>({
    pi, ctx, workspace, job, taskId, signal, dialog,
    prepare: async () => {
      if (!prompt?.trim() || Buffer.byteLength(prompt) > MAX_METADATA_BYTES / 2) throw new Error("INVALID_PROMPT");
      const files: Array<{ name: string; bytes: Buffer }> = [];
      if (type === "zodiac_concept") {
        if (styleRef === undefined) throw new Error("REFERENCE_REQUIRED");
        const references = await listStaticReferences(ART_REPOSITORY, "zodiac_portrait");
        const selected = references.find((reference) => reference.id === styleRef);
        if (!selected) throw new Error("INVALID_REFERENCE");
        const original = readChecked(ART_REPOSITORY, join(ART_REPOSITORY, selected.path), MAX_REFERENCE_BYTES);
        if (!original) throw new Error("INVALID_REFERENCE");
        const style = prepareStaticReference(original, getStaticSpec("zodiac_portrait").canvas);
        files.push({ name: "style.png", bytes: style.png });
      } else if (styleRef !== undefined) {
        if (typeof styleRef !== "string" || !/^[a-z]+$/.test(styleRef)) throw new Error("INVALID_REFERENCE");
        const path = join(ART_REPOSITORY, "reference", "champion-portrait-style", styleRef + ".png");
        const style = readChecked(ART_REPOSITORY, path, MAX_REFERENCE_BYTES);
        if (!style) throw new Error("INVALID_REFERENCE");
        files.push({ name: "style.png", bytes: style });
      }
      const guide = readPlayerReference(workspace, mod, playerRef);
      if (guide) files.push(guide);
      return {
        canvas: getStaticSpec("champion_portrait").canvas,
        references: files,
        receipt: region => ({ type, version: 1, region, prompt, styleRef, aspectRatio: "3:4", background: "transparent" }),
      };
    },
    restore: () => {
      const stored = readGenerationReceipt(workspace, job);
      if (stored && (!("type" in stored) || stored.type !== type)) throw new Error("TASK_MISMATCH");
      return stored as ConceptReceipt | undefined;
    },
    finish: async (_receipt, _bytes, path, savedTaskId) => ({
      action: "generate", type, ok: true, path, taskId: savedTaskId,
    }),
    failed: error => ({ action: "generate", type, ok: false, ...error }),
  });
}
