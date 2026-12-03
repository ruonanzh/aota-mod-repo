import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  checkGameDir,
  checkModInstallDir,
  platformKey,
  readModRepoConfig,
  readState,
  resolveUserPath,
  statePath,
  type ModRepoConfig,
  type PathVerdict,
  type RuntimeState,
} from "../lib/game-paths";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "check_game_paths",
    label: "Check Game Paths",
    description:
      "Check the game directory and the GDPatch mod installation path. This tool is read-only. It never writes .gamer-agent.local.json, never scans Steam, and never creates a directory. Pass gameDir or modInstallDir to check those paths. Omit the arguments to check the paths in .gamer-agent.local.json. Use it when the player gives you a path, or to re-check a remembered path. Use try_set_game_dir when the location is unknown.",
    promptSnippet: "Check game and mod paths without scanning or writing",
    promptGuidelines: [
      "Use check_game_paths when the player gives you a path, or to check a remembered path. It verifies a path without scanning Steam and without writing state.",
      "check_game_paths never writes .gamer-agent.local.json. Checking and recording are separate tools.",
      "A failed check_game_paths changes nothing. Follow its NEXT line to fix the problem. It never creates or installs anything.",
    ],
    parameters: Type.Object({
      gameDir: Type.Optional(
        Type.String({
          description:
            "Game directory to check. Relative paths use the workspace root.",
        }),
      ),
      workshopDir: Type.Optional(
        Type.String({
          description:
            "Optional compatibility argument. AOTA has no Steam Workshop.",
        }),
      ),
      modInstallDir: Type.Optional(
        Type.String({
          description: "Mod install directory to check (optional).",
        }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const cwd = ctx.cwd;
      const cfg: ModRepoConfig = readModRepoConfig(cwd);
      const platform = platformKey();

      const requiredKeys = ["gameDir", "modInstallDir"] as const;
      const workshopRequested = params.workshopDir !== undefined;
      const suppliedKeys = requiredKeys.filter(
        (key) => params[key] !== undefined,
      );
      const explicit = suppliedKeys.length > 0 || workshopRequested;
      const workshopNote = "This game does not support Steam Workshop.";
      const remembered = (v: unknown): string | null =>
        typeof v === "string" && v.trim() ? v : null;

      if (workshopRequested && suppliedKeys.length === 0) {
        return {
          content: [
            {
              type: "text",
              text:
                "FAIL: " +
                workshopNote +
                " No game or mod path was checked.\nNEXT: Pass gameDir or modInstallDir, or omit all arguments to check the recorded paths.",
            },
          ],
          details: {
            ok: false,
            reason: "NOTHING_TO_CHECK",
            checked: {},
            failed: [],
            warnings: [],
            wroteState: false,
          },
        };
      }

      const verdicts: Record<string, PathVerdict> = {};
      const state: RuntimeState = explicit ? {} : readState(cwd);
      const pathFor = (key: (typeof requiredKeys)[number]) => {
        const supplied = params[key];
        return supplied === undefined
          ? remembered(state[key])
          : resolveUserPath(cwd, supplied);
      };
      const paths = {
        gameDir: pathFor("gameDir"),
        modInstallDir: pathFor("modInstallDir"),
      };
      for (const key of requiredKeys) {
        const path = paths[key];
        if (path === null) continue;
        verdicts[key] =
          key === "gameDir"
            ? checkGameDir(path, cfg, platform)
            : checkModInstallDir(path, cfg, platform, paths.gameDir);
      }

      const lines: string[] = [];
      const passed: string[] = [];
      const failed: string[] = [];
      const warnings: string[] = [];
      for (const [key, v] of Object.entries(verdicts)) {
        if (v.ok) {
          const scope =
            key === "modInstallDir"
              ? "matches the game layout; existence is not checked"
              : "verified";
          passed.push(`${key} ${v.path} (${scope})`);
          continue;
        }
        lines.push(`FAIL: ${key} ${v.path ?? "(not given)"} - ${v.reason}`);
        if (v.next) lines.push(`NEXT: ${v.next}`);
        failed.push(key);
      }

      if (!explicit) {
        for (const key of requiredKeys) {
          if (verdicts[key] || failed.includes(key)) continue;
          lines.push(
            `FAIL: ${key} (not recorded) - this path is required for this game type.`,
          );
          lines.push(
            key === "gameDir"
              ? "NEXT: run try_set_game_dir with no arguments to discover the game and record it. See the 'setup-workspace' skill for how to find it if discovery fails."
              : "NEXT: run try_set_game_dir (no arguments) - the mod install target is derived from the game directory.",
          );
          failed.push(key);
        }
      }

      const ok = failed.length === 0;
      const passedPrefix = ok ? "PASS" : "NOTE";
      for (const path of passed) lines.push(`${passedPrefix}: ${path}`);
      if (workshopRequested) lines.push(`NOTE: ${workshopNote}`);
      if (!ok) {
        lines.push(
          `NOTE: nothing was changed (this tool is read-only). State lives only in this workspace's ${statePath(cwd)}. To record the paths, run try_set_game_dir (no arguments). Ask the player only if discovery fails.`,
        );
      }

      return {
        content: [{ type: "text", text: lines.join("\n") }],
        details: { ok, checked: verdicts, failed, warnings, wroteState: false },
      };
    },
  });
}
