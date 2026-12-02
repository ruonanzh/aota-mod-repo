import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { ensureGameDir, readModRepoConfig, readState } from "../lib/game-paths";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "try_set_game_dir",
    label: "Ensure Game Directory",
    description:
      "Makes sure the game directory is recorded and still valid for this platform. It derives the GDPatch mods directory from the verified installation. This tool takes no arguments. It checks the recorded paths, or locates the game and records the paths.",
    promptSnippet: "Ensure the game directory is recorded (locates it when needed)",
    promptGuidelines: [
      "Use try_set_game_dir when a task needs the game location, such as installing a mod. Use it when you are not sure the paths are recorded or still valid.",
      "try_set_game_dir takes no arguments. It checks the recorded paths or locates and records them. You do not have to find the path yourself.",
      "try_set_game_dir only records paths in .gamer-agent.local.json. It never creates or changes anything inside the game.",
    ],
    parameters: Type.Object({}),
    async execute(_id, _params, _s, _u, ctx) {
      const cwd = ctx.cwd;
      let cfg;
      try {
        cfg = readModRepoConfig(cwd);
      } catch {
        throw new Error(
          "INVALID_WORKSPACE_CONFIG: Cannot read mod-repo.json. Reopen or update the game workspace. Do not edit its maintainer configuration.",
        );
      }
      const r = ensureGameDir(cwd, cfg);
      if (r.status === "missing") {
        return {
          content: [
            {
              type: "text",
              text: `FAIL: gameDir not found - ${r.reason}.\nNEXT: see the 'setup-workspace' skill.`,
            },
          ],
          details: {
            ...readState(cwd),
            ok: false,
            reason: "GAME_DIRECTORY_NOT_FOUND",
            wroteState: false,
          },
        };
      }
      const lines = [
        `PASS: gameDir ${r.status === "already" ? "already correct" : "discovered and recorded"} (${r.gameDir})`,
        r.modInstallDir
          ? `modInstallDir (derived from gameDir) ${r.modInstallDir}`
          : "modInstallDir (none - mod-repo.json declares no mod install path for this platform)",
      ];
      for (const w of r.warnings) lines.push(`WARN: ${w}`);
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        details: {
          ...readState(cwd),
          ok: true,
          status: r.status,
          wroteState: r.status === "recorded",
        },
      };
    },
  });
}
