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
  translate: ["action", "query", "locale", "offset"],
  search: ["action", "query", "offset"],
  read: ["action", "path", "query", "offset"],
};
const known = new Set(Object.values(allowed).flat());

// Check raw arguments before pi can coerce a fractional offset to an integer.
function prepareArguments(input: unknown) {
  const args = (input ?? {}) as Record<string, unknown>;
  const { action, query, path, locale, offset } = args;
  if (action !== "translate" && action !== "search" && action !== "read")
    throw new Error("INVALID_ACTION: Use translate, search or read.");
  for (const key of Object.keys(args)) {
    if (!known.has(key))
      throw new Error(`UNKNOWN_PARAMETER: Unknown parameter "${key}". Allowed parameters: ${allowed[action].join(", ")}.`);
    if (!allowed[action].includes(key))
      throw new Error(`INVALID_PARAMETER: "${key}" is not supported for action=${action}.`);
  }
  if (offset !== undefined && (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0))
    throw new Error("INVALID_OFFSET: offset must be a non-negative safe integer.");
  if (locale !== undefined && (typeof locale !== "string" || !/^[a-z]{2}(?:_[a-z]{2})?$/i.test(locale)))
    throw new Error("INVALID_LOCALE: Use a game locale such as zh or zh_TW, or omit locale.");
  if (action === "read") {
    if (typeof path !== "string" || !path.trim())
      throw new Error("INVALID_PATH: Supply a non-empty resource path for read.");
    if (query !== undefined && (typeof query !== "string" || !query.trim()))
      throw new Error("INVALID_QUERY: Supply non-empty query text or omit query for read.");
  } else if (typeof query !== "string" || !query.trim()) {
    throw new Error("INVALID_QUERY: Supply a non-empty query for translate or search.");
  }
  return args as {
    action: keyof typeof allowed;
    query?: string;
    path?: string;
    locale?: string;
    offset?: number;
  };
}

interface QueryResult {
  partial: boolean;
  total: number;
  note?: string;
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
      "Inspect the installed AOTA game pack. Use translate to find English text. Use search to find resource paths, resource references and script identifiers. Search accepts resource paths with or without res:// and lists exact path matches first. Each matching file appears once, with its match sources. Use read with an exact res:// path to inspect resource fields, scene properties or numbered lines reconstructed from compiled GDScript. Use the pagination values returned by the tool to continue reading.",
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal("translate"),
        Type.Literal("search"),
        Type.Literal("read"),
      ]),
      query: Type.Optional(
        Type.String({
          description:
            "Required for translate and search. Supply non-empty literal text. For path search, res:// is optional. For read, optionally start at a matching script line or filter resource fields.",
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
            "Required only for read. Use an exact, case-sensitive res:// path from search or a resource reference.",
        }),
      ),
      offset: Type.Optional(
        Type.Integer({
          minimum: 0,
          maximum: Number.MAX_SAFE_INTEGER,
          description:
            "Zero-based result index. Use the offset returned by the previous page. Keep the other query parameters unchanged.",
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
                  ? "\nNEXT: Search for the resource name. Use the returned path for read."
                  : "\nNEXT: Check the recorded installation and the supported pack or entry format."),
            },
          ],
          details: { ok: missingEntry, reason: missingEntry ? "PACK_ENTRY_NOT_FOUND" : "PACK_READ" },
        };
      }
      const output = [
        result.partial ? "PARTIAL: " + result.source : "PASS: " + result.source,
        query.action === "search" ? "Matching files: " + result.total : undefined,
        result.note,
        ...result.page,
      ];
      if (!result.page.length) output.push("No matching results on this page.");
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
