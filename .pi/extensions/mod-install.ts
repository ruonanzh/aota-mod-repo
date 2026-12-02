import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { checkGameDir, pathsFromGameDir, readModRepoConfig, readState } from "../lib/game-paths";
import { inspectArtifacts } from "../lib/mod-artifacts";
import { relativeWithin, resolveModDir } from "../lib/mod-identity";
import { checkRuntimeDirectories, installArtifacts } from "../lib/mod-installation";

function failure(reason: string, detail: string, next: string) {
  return {
    content: [{ type: "text" as const, text: `FAIL: ${detail}\nNEXT: ${next}` }],
    details: { ok: false, reason, detail },
  };
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "install_mod",
    label: "Install Mod",
    description: "Copies a validated mod's runtime files into GDPatch. Updates a recorded installation in place and preserves its enabled state.",
    promptSnippet: "Install a validated mod into GDPatch",
    promptGuidelines: [
      "Run install_mod after validate_mod passes.",
    ],
    parameters: Type.Object({
      modDir: Type.String({
        description: "Player mod directory under your_mods/. Relative paths start at the workspace root.",
      }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const modDir = resolveModDir(ctx.cwd, params.modDir, true);
      const artifacts = inspectArtifacts(modDir);
      if (!artifacts.ok) {
        return failure("INVALID_ARTIFACTS", artifacts.reason, "Run validate_mod and fix the reported problems.");
      }

      const cfg = readModRepoConfig(ctx.cwd);
      const { gameDir: recorded } = readState(ctx.cwd);
      if (typeof recorded !== "string" || !checkGameDir(recorded, cfg).ok) {
        return failure("NO_TARGET", "The recorded game directory is missing or invalid.", "Run try_set_game_dir or set_game_dir.");
      }
      const gameDir = realpathSync(recorded);
      const mods = pathsFromGameDir(gameDir, cfg).modInstallDir;
      const disabled = mods ? join(dirname(mods), "disabled") : null;
      if (!mods || !disabled || !checkRuntimeDirectories(gameDir, [mods, disabled])) {
        return failure("RUNTIME_NOT_READY", "The GDPatch mods or disabled directory is missing or unsafe.", "Run check_runtime.");
      }
      if (relativeWithin(dirname(mods), modDir) !== null) {
        throw new Error("INVALID_MOD_DIR: Use a workspace mod directory outside the GDPatch runtime.");
      }

      const result = await installArtifacts(modDir, gameDir, mods, disabled, artifacts);
      if (!result.ok) {
        const next = result.reason === "RESTORE_FAILED"
          ? "Restore the previous directory before retrying."
          : "Resolve the reported conflict or check write access, then run install_mod again.";
        return failure(result.reason, result.detail, next);
      }
      const id = artifacts.identity.id;
      const action = result.changed ? "Installed" : "Found the same runtime files for";
      const disabledNote = result.disabled ? "\nNOTE: The mod is disabled." : "";
      return {
        content: [{ type: "text", text: `PASS: ${action} ${id} at ${result.target}.${disabledNote}` }],
        details: {
          ok: true,
          modId: id,
          installedDir: basename(result.target),
          installedPath: result.target,
          disabled: result.disabled,
        },
      };
    },
  });
}
