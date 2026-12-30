import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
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

function prepareArguments(input: unknown) {
  const args = (input ?? {}) as Record<string, unknown>;
  if (args.action === "uninstall")
    throw new Error("UNSUPPORTED_ACTION: install_mod only installs or updates mods. Uninstallation is not supported.");
  if ("action" in Object(args))
    throw new Error("INVALID_PARAMETER: Omit action. Supply only modDir to install or update a mod.");
  return args as { modDir: string };
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "install_mod",
    label: "Install or Update Mod",
    description: "Install or update a validated workspace mod in the recorded game installation. Reuse the project's recorded directory. If the preferred directory is occupied, choose an available directory without overwriting another project. Report conflicting GDPatch mod IDs. Preserve the existing enabled or disabled state. Return the mod ID, actual installation path and enabled status.",
    promptSnippet: "Install or update a validated GDPatch mod",
    promptGuidelines: [
      "Use install_mod only after the player agrees to installation or update and validate_mod passes.",
      "When install_mod succeeds, report the actual installation path and enabled status. Use its verification result directly.",
      "If install_mod reports a mod ID conflict, explain the conflict before changing the mod ID.",
    ],
    parameters: Type.Object({
      modDir: Type.String({
        description: "Path to the validated project directory under your_mods/. Relative paths start at the workspace root.",
      }),
    }, { additionalProperties: false }),
    prepareArguments,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const modDir = resolveModDir(ctx.cwd, prepareArguments(params).modDir, true);
      const artifacts = inspectArtifacts(modDir);
      if (!artifacts.ok)
        return failure("INVALID_ARTIFACTS", artifacts.reason, "Run validate_mod and fix the reported problems.");

      const cfg = readModRepoConfig(ctx.cwd);
      const { gameDir: recorded } = readState(ctx.cwd);
      if (typeof recorded !== "string" || !checkGameDir(recorded, cfg).ok)
        return failure("NO_TARGET", "The recorded game directory is missing or invalid.", "Run try_set_game_dir or set_game_dir.");
      const gameDir = realpathSync(recorded);
      const mods = pathsFromGameDir(gameDir, cfg).modInstallDir;
      if (!mods || !checkRuntimeDirectories(gameDir, [mods]))
        return failure("RUNTIME_NOT_READY", "The GDPatch mods directory is missing or unsafe.", "Run check_runtime.");
      if (relativeWithin(dirname(mods), modDir) !== null)
        throw new Error("INVALID_MOD_DIR: Use a workspace mod directory outside the GDPatch runtime.");

      const result = await installArtifacts(modDir, gameDir, mods, artifacts);
      if (!result.ok) return failure(result.reason, result.detail, result.next);
      const id = artifacts.identity.id;
      return {
        content: [{ type: "text", text: [
          `PASS: ${result.updated ? "Updated" : "Installed"} and verified ${id}.`,
          `Installed path: ${result.target}`,
          "Enabled: " + (result.enabled ? "yes" : "no"),
          ...result.notes.map(note => "NOTE: " + note),
        ].join("\n") }],
        details: {
          ok: true, modId: id, installedDir: basename(result.target), installedPath: result.target,
          installed: true, verified: true, enabled: result.enabled,
        },
      };
    },
  });
}
