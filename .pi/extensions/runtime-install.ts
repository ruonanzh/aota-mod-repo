import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { runRuntime } from "../lib/runtime";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "install_runtime",
    label: "Install Runtime",
    description: "Installs bundled GDPatch files in the recorded game directory. On macOS, fills an empty launch option when Steam is closed or reports the remaining step.",
    promptSnippet: "Install the bundled GDPatch runtime in the recorded game directory",
    promptGuidelines: ["Use install_runtime when check_runtime reports missing GDPatch files."],
    parameters: Type.Object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      return runRuntime(ctx.cwd, true);
    },
  });
}
