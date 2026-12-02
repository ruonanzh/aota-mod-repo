import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { inspectArtifacts } from "../lib/mod-artifacts";
import { resolveModDir } from "../lib/mod-identity";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "validate_mod",
    label: "Validate Mod",
    description: "Checks a GDPatch manifest and its runtime files. Reports the checks that ran. Leaves files unchanged.",
    promptSnippet: "Check a mod's GDPatch manifest and runtime files",
    promptGuidelines: [
      "Run validate_mod on the mod directory before install_mod.",
    ],
    parameters: Type.Object({
      modDir: Type.String({
        description: "Path to the mod directory. Relative paths start at the workspace root.",
      }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const modDir = resolveModDir(ctx.cwd, params.modDir);
      const result = inspectArtifacts(modDir);
      if (!result.ok) {
        return {
          content: [{
            type: "text",
            text: `FAIL: ${result.reason}\nNEXT: Fix the reported file or manifest field and run validate_mod again.`,
          }],
          details: { ok: false, errors: [result.reason], warnings: [] },
        };
      }
      return {
        content: [{
          type: "text",
          text: `PASS: Checked ${result.checks.join(", ")} for ${result.identity.id}. Game loading and behavior still need a test.`,
        }],
        details: { ok: true, errors: [], warnings: [], modId: result.identity.id },
      };
    },
  });
}
