import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { checkGameDir, pathsFromGameDir, readModRepoConfig, readState } from "../lib/game-paths";
import { inspectArtifacts } from "../lib/mod-artifacts";
import { relativeWithin, resolveModDir } from "../lib/mod-identity";
import { checkRuntimeDirectories, installArtifacts, uninstallArtifacts } from "../lib/mod-installation";

function failure(reason: string, detail: string, next: string) {
  return {
    content: [{ type: "text" as const, text: `FAIL: ${detail}\nNEXT: ${next}` }],
    details: { ok: false, reason, detail },
  };
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "install_mod",
    label: "Install or Uninstall Mod",
    description: "Install and verify a validated workspace mod. Report its mod ID, installed path and enabled status. Preserve the player's enabled settings. Uninstall removes the recorded game copy and keeps the workspace source.",
    promptSnippet: "Install a validated GDPatch mod or uninstall its recorded copy",
    promptGuidelines: [
      "For installation, run install_mod after validate_mod passes.",
      "After install_mod succeeds, use its verification result directly. Skip repeated file checks. Confirm loading after the game restarts.",
      "Use install_mod with action=uninstall when the player requests removal.",
    ],
    parameters: Type.Object({
      action: Type.Optional(Type.Union([Type.Literal("install"), Type.Literal("uninstall")], {
        description: "Use install by default. Use uninstall to remove the recorded game copy.",
      })),
      modDir: Type.String({
        description: "Player mod directory under your_mods/. Relative paths start at the workspace root.",
      }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const modDir = resolveModDir(ctx.cwd, params.modDir, true);
      const action = params.action ?? "install";
      if (action !== "install" && action !== "uninstall") throw new Error("INVALID_ACTION: Choose install or uninstall.");
      const artifacts = action === "install" ? inspectArtifacts(modDir) : null;
      if (artifacts && !artifacts.ok) {
        return failure("INVALID_ARTIFACTS", artifacts.reason, "Run validate_mod and fix the reported problems.");
      }

      const cfg = readModRepoConfig(ctx.cwd);
      const { gameDir: recorded } = readState(ctx.cwd);
      if (typeof recorded !== "string" || !checkGameDir(recorded, cfg).ok) {
        return failure("NO_TARGET", "The recorded game directory is missing or invalid.", "Run try_set_game_dir or set_game_dir.");
      }
      const gameDir = realpathSync(recorded);
      const mods = pathsFromGameDir(gameDir, cfg).modInstallDir;
      if (!mods || !checkRuntimeDirectories(gameDir, [mods])) {
        return failure("RUNTIME_NOT_READY", "The GDPatch mods directory is missing or unsafe.", "Run check_runtime.");
      }
      if (relativeWithin(dirname(mods), modDir) !== null) {
        throw new Error("INVALID_MOD_DIR: Use a workspace mod directory outside the GDPatch runtime.");
      }

      const result = artifacts
        ? await installArtifacts(modDir, gameDir, mods, artifacts)
        : await uninstallArtifacts(modDir, gameDir, mods);
      if (!result.ok) {
        if (result.reason === "UNINSTALL_CLEANUP") {
          return {
            content: [{ type: "text", text: `PARTIAL: ${result.detail}\nNEXT: Check write access and clean up the named temporary directory.` }],
            details: { ok: false, action, installed: false, reason: result.reason },
          };
        }
        const next = result.reason === "RESTORE_FAILED"
          ? "Restore the previous directory before retrying."
          : "Resolve the reported conflict or check write access, then run install_mod again.";
        return failure(result.reason, result.detail, next);
      }
      const id = basename(result.target);
      if (action === "uninstall") {
        return {
          content: [{ type: "text", text: result.changed ? `PASS: Uninstalled ${id}.` : `PASS: No installed copy of ${id} remains.` }],
          details: { ok: true, action, modId: id, installed: false, changed: result.changed },
        };
      }
      const verb = result.changed ? "Installed and verified" : "Verified the existing installation of";
      return {
        content: [{ type: "text", text: [
          `PASS: ${verb} ${id}.`,
          `Installed path: ${result.target}`,
          "Enabled: yes",
          "Restart the game through Steam to apply the mod.",
        ].join("\n") }],
        details: {
          ok: true,
          modId: id,
          installedDir: basename(result.target),
          installedPath: result.target,
          action,
          installed: true,
          verified: true,
          enabled: true,
          changed: result.changed,
        },
      };
    },
  });
}
