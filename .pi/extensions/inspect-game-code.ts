import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  checkGameDir,
  platformKey,
  readModRepoConfig,
  readState,
} from "../lib/game-paths";

class PackError extends Error {}

const allowed = {
  translate: ["action", "query", "locale", "offset", "limit"],
  search: ["action", "query", "offset", "limit", "context", "path"],
  read: ["action", "path", "query", "offset", "limit"],
};
const known = new Set(Object.values(allowed).flat());

// Check raw arguments before pi can coerce a fractional offset to an integer.
function prepareArguments(input: unknown) {
  const args = (input ?? {}) as Record<string, unknown>;
  const { action, query, path, locale, offset, context, limit } = args;
  if (action !== "translate" && action !== "search" && action !== "read")
    throw new Error("INVALID_ACTION: Use translate, search or read.");
  for (const key of Object.keys(args)) {
    if (key === "line")
      throw new Error("UNKNOWN_PARAMETER: Use offset instead of line to specify the starting source line.");
    if (!known.has(key))
      throw new Error(`UNKNOWN_PARAMETER: Unknown parameter "${key}". Allowed parameters: ${allowed[action].join(", ")}.`);
    if (!allowed[action].includes(key))
      throw new Error(`INVALID_PARAMETER: "${key}" is not supported for action=${action}.`);
  }
  if (context !== undefined && (typeof context !== "number" || !Number.isInteger(context) || context < 0 || context > 10))
    throw new Error("INVALID_CONTEXT: context must be an integer from 0 to 10.");
  if (limit !== undefined && (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1))
    throw new Error("INVALID_LIMIT: limit must be a positive safe integer.");
  if (offset !== undefined && (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 1))
    throw new Error("INVALID_OFFSET: offset must be a positive safe integer. Line and result numbers start at 1.");
  if (locale !== undefined && (typeof locale !== "string" || !/^[a-z]{2}(?:_[a-z]{2})?$/i.test(locale)))
    throw new Error("INVALID_LOCALE: Use a game locale such as zh or zh_TW, or omit locale.");
  if (action === "search" && path !== undefined) {
    if (typeof path !== "string" || !path.trim())
      throw new Error("INVALID_PATH: Supply a non-empty script path or omit path to search the entire game pack.");
    if (!/\.gdc?$/.test(path.trim()))
      throw new Error("INVALID_PATH: A search path must identify a GDScript file. To inspect resource fields, use action=read with path and query.");
  }
  if (action === "read") {
    if (typeof path !== "string" || !path.trim())
      throw new Error("INVALID_PATH: Supply a non-empty resource path for read.");
    if (query !== undefined && (typeof query !== "string" || !query.trim()))
      throw new Error("INVALID_QUERY: Supply non-empty query text or omit query for read.");
    if (query !== undefined && /\.gdc?$/.test(path.trim()))
      throw new Error("INVALID_PARAMETER: To find text in a script, use action=search with path and query. To read script lines, use action=read with path, offset and limit.");
  } else if (typeof query !== "string" || !query.trim()) {
    throw new Error("INVALID_QUERY: Supply a non-empty query for translate or search.");
  }
  return args as {
    action: keyof typeof allowed;
    query?: string;
    path?: string;
    locale?: string;
    offset?: number;
    context?: number;
    limit?: number;
  };
}

interface QueryResult {
  partial: boolean;
  total: number;
  note?: string;
  lastLine?: number;
  unread?: { count: number; errors: string[] };
  page: string[];
  next: number | null;
  source: string;
  provenance: { steamBuild: string; godotVersion: string; packIndex: string };
}

function runQuery(path: string, workerData: object, signal?: AbortSignal) {
  return new Promise<QueryResult>((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(path, { workerData });
    const stop = () => {
      void worker.terminate();
      reject(new Error("QUERY_CANCELLED: Inspection stopped."));
    };
    signal?.addEventListener("abort", stop, { once: true });
    worker.once(
      "message",
      (message: { result?: QueryResult; error?: string; code?: string }) => {
        if (message.result) resolve(message.result);
        else
          reject(
            message.error
              ? Object.assign(new PackError(message.error), { code: message.code })
              : new Error("The pack reader returned no result."),
          );
      },
    );
    worker.once("error", reject);
    worker.once("exit", () => {
      signal?.removeEventListener("abort", stop);
      reject(new Error("The pack reader exited before returning a result."));
    });
  });
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "inspect_game_code",
    label: "Inspect Game Code",
    description:
      "Inspect the installed AOTA game pack. Use translate to find English text. Use search like grep to find resource paths, resource references and script code. Supply path to search a single script. Omit path to search the entire game pack. Use context to include surrounding code. Use read with path, offset and limit to read numbered script lines or resource fields. Source line numbers start at 1. Compiled GDScript preserves line numbers but omits comments and original spacing.",
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal("translate"),
        Type.Literal("search"),
        Type.Literal("read"),
      ]),
      query: Type.Optional(
        Type.String({
          description:
            "Required for translate and search. Supply non-empty literal text. Matching is case-insensitive. For path search, res:// is optional. For read, use query only to filter resource or scene fields. To find text in a script, use search with path.",
        }),
      ),
      locale: Type.Optional(
        Type.String({
          description:
            "Only for translate. Use a game locale such as zh or zh_TW. Default: zh. Omit this parameter to use the default.",
        }),
      ),
      path: Type.Optional(
        Type.String({
          description:
            "Required for read. Optional for search. Use an exact, case-sensitive res:// path. For search, supply a GDScript file to restrict the search to that file. Omit path to search the entire game pack.",
        }),
      ),
      context: Type.Optional(
        Type.Integer({
          minimum: 0,
          maximum: 10,
          description:
            "Only for search. Show this many code lines before and after a match. A single-script search shows each matching line. A whole-pack search shows the first script match in each file. Default: 3. Range: 0 to 10. Use 0 for compact results.",
        }),
      ),
      limit: Type.Optional(
        Type.Integer({
          minimum: 1,
          maximum: Number.MAX_SAFE_INTEGER,
          description:
            "Maximum number of results to return. For read, count script lines or resource fields. For a single-script search, count matching lines. For a whole-pack search, count matching files. For translate, count translation entries. Default: 45. Output is limited to 32 KiB per page.",
        }),
      ),
      offset: Type.Optional(
        Type.Integer({
          minimum: 1,
          maximum: Number.MAX_SAFE_INTEGER,
          description:
            "One-based starting position. For script reads, use the source line number. For resource reads, use the field row number after filtering. For search and translate, use the result number. Default: 1. To continue, copy the offset returned by the previous page.",
        }),
      ),
    }, { additionalProperties: false }),
    prepareArguments,
    async execute(_id, input, signal, _onUpdate, ctx) {
      const params = prepareArguments(input);
      const query = {
        ...params,
        query: params.query?.trim(),
        path: params.path?.trim(),
      };
      const platform = platformKey();
      const verdict = checkGameDir(
        readState(ctx.cwd).gameDir,
        readModRepoConfig(ctx.cwd),
        platform,
      );
      if (!verdict.ok)
        return {
          content: [
            {
              type: "text",
              text: "FAIL: The recorded game directory is unavailable.\nNEXT: Run try_set_game_dir.",
            },
          ],
          details: { ok: false, reason: "NO_TARGET" },
        };
      let result: QueryResult;
      try {
        result = await runQuery(
          join(ctx.cwd, "tools/inspect-game/query.mjs"),
          { gameDir: verdict.path, platform, query },
          signal,
        );
      } catch (error) {
        if (signal?.aborted) throw error;
        if (!(error instanceof PackError))
          throw new Error("PACK_READER_ERROR: " + (error instanceof Error ? error.message : String(error)));
        const missingEntry = "code" in error && error.code === "PACK_ENTRY_NOT_FOUND";
        return {
          content: [
            {
              type: "text",
              text:
                (missingEntry ? "WARN: PACK_ENTRY_NOT_FOUND\n" : "FAIL: ") +
                error.message +
                (missingEntry
                  ? "\nNEXT: Search for the resource name without path. Use the returned path for search or read."
                  : "\nNEXT: Check the recorded installation and the supported pack or entry format."),
            },
          ],
          details: { ok: missingEntry, reason: missingEntry ? "PACK_ENTRY_NOT_FOUND" : "PACK_READ" },
        };
      }
      const output = [
        result.partial ? "PARTIAL: " + result.source : "PASS: " + result.source,
        result.note,
        query.action === "search"
          ? (query.path ? "Matching lines: " : "Matching files: ") + result.total
          : undefined,
        ...result.page,
      ];
      if (result.lastLine !== undefined) {
        output.length = 0;
        output.push(
          "WARN: Source line " + query.offset + " exceeds the last available line " + result.lastLine + ".",
          "NEXT: Use offset=" + result.lastLine + " or an earlier source line.",
        );
      } else if (!result.total) {
        output.push("No matching results on this page.");
      } else if (!result.page.length) {
        output.push("NOTE: offset=" + query.offset + " is past the " + result.total + " available results.");
      }
      if (result.next !== null)
        output.push("More results: offset=" + result.next);
      if (result.unread)
        output.push(
          "NOTE: Could not read " + result.unread.count + " entries.",
          ...result.unread.errors,
          "NEXT: Check the listed entries. Search results may be incomplete.",
        );
      else if (result.partial)
        output.push(
          "NEXT: Inspect a narrower resource or script. Some records could not be decoded.",
        );
      return {
        content: [{ type: "text", text: output.filter(Boolean).join("\n") }],
        details: {
          ok: true,
          partial: result.partial,
          total: result.total,
          nextOffset: result.next,
          provenance: result.provenance,
        },
      };
    },
  });
}
