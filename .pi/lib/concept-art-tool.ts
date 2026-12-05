import { realpathSync } from "node:fs";
import {
  findBoundMod, imageUri, jobPath, MAX_METADATA_BYTES, MAX_REFERENCE_BYTES, modFile, prepareImage, readRequired,
  type ArtSettingsSource, type ArtToolContext,
} from "./art-tool-files.ts";
import {
  readGenerationReceipt, runPaidArtJob, type ArtJobFailure, type ConsentDialog, type GenerationReceipt,
} from "./paid-art-job.ts";

interface ConceptArtParams {
  modDir?: string;
  name?: string;
  prompt?: string;
  playerRef?: string;
  taskId?: string;
}

type ConceptReceipt = GenerationReceipt & { type: "concept" };
type ConceptResult = { action: "generate"; type: "concept" } & (
  | { ok: true; path: string; taskId?: string }
  | ({ ok: false } & ArtJobFailure)
);

export async function runConceptArtTool(
  pi: ArtSettingsSource, ctx: ArtToolContext, params: ConceptArtParams, signal: AbortSignal | undefined, dialog: ConsentDialog,
): Promise<ConceptResult> {
  const { taskId, prompt, playerRef } = params;
  if (!params.modDir) throw new Error("INVALID_MOD_DIR");
  if (taskId !== undefined && (prompt !== undefined || playerRef !== undefined)) throw new Error("INVALID_RESUME_OPTIONS");

  const workspace = realpathSync(ctx.cwd);
  const mod = findBoundMod(ctx, workspace, params);
  const job = jobPath(workspace, mod, "concept-art-", params.name);
  return runPaidArtJob<ConceptReceipt, ConceptResult>({
    pi, ctx, workspace, job, taskId, signal, dialog,
    prepare: async () => {
      if (!prompt?.trim() || Buffer.byteLength(prompt) > MAX_METADATA_BYTES / 2) throw new Error("INVALID_PROMPT");
      const guide = playerRef === undefined ? undefined
        : prepareImage(readRequired(workspace, modFile(workspace, mod, playerRef, ".png"), MAX_REFERENCE_BYTES));
      return {
        uploads: guide ? [imageUri(guide)] : [],
        files: guide ? [{ name: "identity.png", bytes: guide }] : [],
        receipt: region => ({ type: "concept", version: 1, region, prompt, aspectRatio: "3:4", background: "transparent" }),
      };
    },
    restore: () => {
      const stored = readGenerationReceipt(workspace, job);
      if (stored && (!("type" in stored) || stored.type !== "concept")) throw new Error("TASK_MISMATCH");
      return stored as ConceptReceipt | undefined;
    },
    finish: async (_receipt, _bytes, path, savedTaskId) => ({
      action: "generate", type: "concept", ok: true, path, taskId: savedTaskId,
    }),
    failed: error => ({ action: "generate", type: "concept", ok: false, ...error }),
  });
}
