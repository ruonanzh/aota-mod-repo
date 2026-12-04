import { createCodemodeExtension, parseFrontmatter, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";

export default function artistCodemode(profile: URL, previewTool: string): (pi: ExtensionAPI) => void {
  return (pi) => {
    const { frontmatter } = parseFrontmatter<{ codemode?: { mode?: unknown } }>(readFileSync(profile, "utf8"));
    // Require an explicit opt-in before allowing direct calls.
    const mode = frontmatter.codemode?.mode === "on" ? "on" : "only";

    createCodemodeExtension({ mode })(pi);
    if (mode === "only") {
      // Also reject direct calls to tools that Codemode has hidden from the model.
      pi.on("tool_call", (event) => {
        if (event.parentToolCallId || event.toolName === "codemode" || event.toolName === previewTool) return;
        return { block: true, reason: "CODEMODE_REQUIRED" };
      });
    }
  };
}
