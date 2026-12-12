import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { checkedPath } from "./art-tool-files.ts";

const cardName = "design-card.modpage.html";

function markdownPath(path: string) {
  return path.split("/").map(part => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29")).join("/");
}

export function registerIconChatDelivery(pi: ExtensionAPI) {
  const pending = new Map<string, Set<string>>();
  pi.on?.("session_shutdown", (_event, ctx) => { pending.delete(ctx.sessionManager.getSessionId()); });
  pi.on?.("turn_end", async (_event, ctx) => {
    const session = ctx.sessionManager.getSessionId();
    const paths = pending.get(session);
    if (!paths) return;
    for (const png of paths) {
      const card = png.slice(0, png.lastIndexOf("/") + 1) + cardName;
      let bytes: Buffer;
      try {
        if (!checkedPath(ctx.cwd, join(ctx.cwd, png), "file")) { paths.delete(png); continue; }
        if (!checkedPath(ctx.cwd, join(ctx.cwd, card), "file")) continue;
        bytes = await readFile(join(ctx.cwd, card));
      } catch {
        // A preview can be removed or replaced between tool calls.
        paths.delete(png);
        continue;
      }
      if (pending.get(session) !== paths || !paths.has(png)) continue;
      // The renderer writes the title and language before any embedded PNGs.
      const header = bytes.toString("utf8", 0, 8192);
      const title = header.match(/<title>([^<]+)<\/title>/i)?.[1];
      if (!title) continue;
      const label = title.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"')
        .replaceAll("&amp;", "&").replace(/\s+/g, " ").replace(/[\\\[\]<>*_!`]/g, "\\$&");
      const cardLabel = /<html lang="zh/i.test(header) ? `打开${label}设计卡` : `Open ${label} design card`;
      // Match Pi Desktop's editor revision for UTF-8 files.
      const revision = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
      pi.sendMessage({
        customType: "pi-desktop-editor-saved", display: false,
        details: { path: card, revision },
        content: `Copy the following two Markdown lines into the text of your next assistant message, before its tool calls. Then continue with any remaining requested icons.\n\n![${label}](${markdownPath(png)})\n\n[${cardLabel}](${markdownPath(card)})`,
      }, { triggerTurn: false });
      paths.delete(png);
    }
    if (pending.get(session) === paths && !paths.size) pending.delete(session);
  });
  return (ctx: ExtensionContext, png: string) => {
    if (!pi.on || checkedPath(ctx.cwd, join(ctx.cwd, dirname(png), cardName), "file")) return;
    const session = ctx.sessionManager.getSessionId();
    const paths = pending.get(session) ?? new Set<string>();
    paths.add(png);
    pending.set(session, paths);
  };
}
