import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { randomUUID } from "node:crypto";
import { pathStat, resolveModDir } from "../lib/mod-identity.ts";
import { getTripoConfig, askTripoPermission } from "../lib/tripo.ts";
import { ImageError, requestConceptImage, validTaskId } from "../lib/tripo-image.ts";
import { decodePng } from "../lib/art-png.ts";

function failure(reason: string, next: string) {
  return {
    content: [{ type: "text" as const, text: `FAIL: ${reason}\nNEXT: ${next}` }],
    details: { ok: false, path: "" },
  };
}

export default function conceptArt(pi: ExtensionAPI) {
  pi.registerTool({
    name: "generate_concept_art",
    label: "Generate Concept Art",
    description: "Generate a character concept PNG with Tripo, or retrieve an existing Tripo task. Save the image under the mod's preview directory for player approval.",
    parameters: Type.Object({
      modDir: Type.String({ description: "Path to the bound mod directory under your_mods." }),
      name: Type.String({ description: "A new preview name. Use letters, digits, hyphens or underscores." }),
      prompt: Type.Optional(Type.String({ description: "Describe the character design to generate." })),
      taskId: Type.Optional(Type.String({ description: "Retrieve this Tripo task without submitting another generation." })),
    }),
    async execute(_callId, params, signal, _update, ctx) {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(params.name)) throw new Error("INVALID_NAME: Use a short preview name with letters, digits, hyphens or underscores.");
      if (params.taskId !== undefined && !validTaskId(params.taskId)) throw new Error("INVALID_TASK_ID: Supply the existing Tripo task ID.");
      if (Boolean(params.prompt?.trim()) === Boolean(params.taskId)) throw new Error("INVALID_ARGS: Supply either prompt or taskId.");
      const entries = ctx.sessionManager.getEntries();
      if (entries.some((entry) => entry.type === "custom" && entry.customType === "game-helper")) {
        throw new Error("HELPER_READ_ONLY: Use a mod-development session for concept art.");
      }
      const binding = entries.findLast((entry) => entry.type === "custom" && entry.customType === "mod");
      const boundPath = binding?.type === "custom" ? (binding.data as { modPath?: string } | undefined)?.modPath : undefined;
      if (!boundPath) throw new Error("NO_BOUND_MOD: Bind the mod directory before creating a preview.");
      const mod = resolveModDir(ctx.cwd, params.modDir, true);
      if (mod !== resolveModDir(ctx.cwd, boundPath, true)) throw new Error("WRONG_MOD: Use the bound mod directory.");
      const preview = join(mod, ".preview");
      const dir = join(preview, "concept-" + params.name);
      for (const path of [preview, dir]) {
        const st = pathStat(path);
        if (st && !st.isDirectory()) throw new Error("INVALID_PREVIEW: Expected a directory without symbolic links.");
      }
      const out = join(dir, "concept.png");
      const receipt = join(dir, "task.txt");
      if (pathStat(out)) return failure("The concept preview already exists.", "Show the existing preview or choose a new preview name.");
      let taskId = params.taskId;
      if (pathStat(dir)) {
        const recorded = pathStat(receipt);
        if (recorded && !recorded.isFile()) throw new Error("INVALID_PREVIEW: Invalid task receipt.");
        if (recorded) {
          const prior = (await readFile(receipt, "utf8")).trim();
          if (!validTaskId(prior)) throw new Error("INVALID_PREVIEW: Invalid stored task ID.");
          if (taskId && taskId !== prior) throw new Error("TASK_MISMATCH: This preview belongs to another task.");
          if (!taskId) return failure("This preview already has a Tripo task.", `Retrieve it with taskId=${prior} and the same preview name.`);
        } else if (!taskId) {
          return failure("This preview name is already reserved.", "Check Tripo for an existing task and retrieve it by taskId.");
        }
      }
      let config;
      try {
        config = await getTripoConfig(pi, ctx);
      } catch (error) {
        if (error instanceof Error && /^TRIPO_(KEY_REQUIRED|CONFIG_INVALID):/.test(error.message)) {
          return failure("Tripo settings are unavailable.", "Configure the selected Tripo site and key in app settings.");
        }
        throw error;
      }
      if (!taskId && !(await askTripoPermission(ctx, config, { message: "Generate one concept image using your Tripo API credits?", operation: "image", signal }))) {
        return failure("Tripo generation was not confirmed.", "Use a player-supplied concept or confirm a new generation.");
      }
      if (signal?.aborted) return failure("The request was cancelled.", "Resume when ready.");
      await mkdir(preview, { recursive: true });
      if (!pathStat(preview)?.isDirectory()) throw new Error("INVALID_PREVIEW: Invalid preview directory.");
      try {
        await mkdir(dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (!taskId) return failure("This preview name is already reserved.", "Check the task receipt before retrying.");
      }
      if (!pathStat(dir)?.isDirectory()) throw new Error("INVALID_PREVIEW: Invalid concept directory.");
      const temp = join(dir, randomUUID() + ".tmp");
      try {
        const bytes = await requestConceptImage({
          ...config, prompt: params.prompt, taskId, signal,
          recordTask: async (id) => {
            taskId = id;
            try {
              await writeFile(receipt, id + "\n", { flag: "wx" });
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
              if (!pathStat(receipt)?.isFile() || (await readFile(receipt, "utf8")).trim() !== id) throw new Error("TASK_MISMATCH");
            }
          },
        });
        decodePng(bytes);
        await writeFile(temp, bytes, { flag: "wx" });
        await link(temp, out);
      } catch (error) {
        const reason = error instanceof ImageError ? error.code : "CONCEPT_PREVIEW_FAILED";
        if (reason === "TASK_FAILED") return failure(reason, "Inspect the failed task before requesting a new generation.");
        return failure(reason, taskId ? `Retrieve taskId=${taskId} using the same preview name.` : "Check the Tripo task list before submitting another generation.");
      } finally {
        await rm(temp, { force: true });
      }
      const path = relative(ctx.cwd, out).split("\\").join("/");
      return { content: [{ type: "text", text: `PASS: Saved concept image to ${path}.` }], details: { ok: true, path } };
    },
  });
}
