import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { closeSync, openSync, readSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkedPath } from "./art-tool-files.ts";

const cardName = "design-card.modpage.html";

// The renderer writes the title and language in the header, before any embedded PNGs.
function cardHeader(path: string) {
  const header = Buffer.alloc(8192);
  const file = openSync(path, "r");
  try {
    const count = readSync(file, header, 0, header.length, 0);
    return header.toString("utf8", 0, count);
  } finally {
    closeSync(file);
  }
}

function markdownPath(path: string) {
  return path.split("/").map(part => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29")).join("/");
}

export function registerIconChatDelivery(pi: ExtensionAPI) {
  const pending = new Map<string, Set<string>>();
  pi.on?.("session_shutdown", (_event, ctx) => { pending.delete(ctx.sessionManager.getSessionId()); });
  pi.on?.("turn_end", (_event, ctx) => {
    const session = ctx.sessionManager.getSessionId();
    const paths = pending.get(session);
    if (!paths) return;
    for (const png of paths) {
      const card = png.slice(0, png.lastIndexOf("/") + 1) + cardName;
      let header: string;
      try {
        if (!checkedPath(ctx.cwd, join(ctx.cwd, png), "file")) { paths.delete(png); continue; }
        if (!checkedPath(ctx.cwd, join(ctx.cwd, card), "file")) continue;
        header = cardHeader(join(ctx.cwd, card));
      } catch {
        // A preview can be removed or replaced between tool calls.
        paths.delete(png);
        continue;
      }
      const title = header.match(/<title>([^<]+)<\/title>/i)?.[1];
      if (!title) continue;
      const label = title.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"')
        .replaceAll("&amp;", "&").replace(/\s+/g, " ").replace(/[\\\[\]<>*_!`]/g, "\\$&");
      const cardLabel = /<html lang="zh/i.test(header) ? `打开${label}设计卡` : `Open ${label} design card`;
      pi.sendMessage({
        customType: "aota-design-card-ready", display: false,
        content: `Copy the following two Markdown lines into the text of your next assistant message, before its tool calls. Then continue with any remaining requested icons.\n\n![${label}](${markdownPath(png)})\n\n[${cardLabel}](${markdownPath(card)})`,
      }, { triggerTurn: false });
      paths.delete(png);
    }
    if (!paths.size) pending.delete(session);
  });
  return (ctx: ExtensionContext, png: string) => {
    if (!pi.on || checkedPath(ctx.cwd, join(ctx.cwd, dirname(png), cardName), "file")) return;
    const session = ctx.sessionManager.getSessionId();
    const paths = pending.get(session) ?? new Set<string>();
    paths.add(png);
    pending.set(session, paths);
  };
}
