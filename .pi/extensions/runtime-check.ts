import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { runRuntime } from "../lib/runtime";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "check_runtime",
    label: "Check Runtime",
    description: "Checks the GDPatch loader, the active and disabled mod directories, and the Steam launch option on macOS. This tool is read-only.",
    promptSnippet: "Check the GDPatch runtime after recording the game directory",
    promptGuidelines: [
      "Use check_runtime when the player asks if GDPatch is ready or after install_runtime.",
    ],
    parameters: Type.Object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      return runRuntime(ctx.cwd, false);
    },
  });
}
