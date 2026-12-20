// Read only the pack index and requested entries. Run outside the agent event loop.
import {
  openSync,
  readSync,
  closeSync,
  fstatSync,
  existsSync,
  readFileSync,
} from "node:fs";
import { join, basename, dirname } from "node:path";
import { createHash } from "node:crypto";
import { parentPort, workerData } from "node:worker_threads";
import { PackError, Reader, resourceFields, scriptLines } from "./formats.mjs";

function isPackError(error) {
  return error instanceof PackError ||
    ["ENOENT", "EACCES", "EPERM", "EISDIR", "EIO", "ENOTDIR"].includes(error?.code);
}

const MB = 1024 * 1024;
function range(fd, offset, length) {
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    length < 0 ||
    length > 32 * MB
  )
    throw new PackError("Pack section exceeds the inspection limit.");
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = readSync(fd, buf, done, length - done, offset + done);
    if (!n) throw new PackError("Truncated game pack.");
    done += n;
  }
  return buf;
}

function indexPack(fd) {
  const size = fstatSync(fd).size;
  let start = 0,
    end = size;
  if (range(fd, 0, 4).toString() !== "GDPC") {
    const footer = new Reader(range(fd, size - 12, 12));
    const length = footer.u64();
    if (footer.string(4) !== "GDPC")
      throw new PackError("No external or embedded Godot game pack found.");
    end -= 12;
    start = end - length;
  }
  const h = new Reader(range(fd, start, 40));
  if (h.string(4) !== "GDPC" || ![3, 4].includes(h.u32()))
    throw new PackError("Unsupported game pack format.");
  const engine = [h.u32(), h.u32(), h.u32()].join(".");
  if (h.u32() & ~2) throw new PackError("Unsupported game pack flags.");
  const base = start + h.u64(),
    directory = start + h.u64();
  const index = range(fd, directory, end - directory);
  const signature = createHash("sha256")
    .update(index)
    .digest("hex")
    .slice(0, 16);
  const r = new Reader(index),
    files = new Map();
  const count = r.u32();
  for (let i = 0; i < count; i++) {
    const path = r.string(),
      offset = base + r.u64(),
      length = r.u64();
    r.bytes(16);
    const flags = r.u32();
    if (offset + length > end) throw new PackError("Pack entry exceeds file bounds.");
    files.set(path, { offset, length, flags });
  }
  function read(path) {
    const entry = files.get(path);
    if (!entry) throw new PackError("Pack has no entry: res://" + path);
    if (entry.flags) throw new PackError("Unsupported entry flags for " + path);
    return range(fd, entry.offset, entry.length);
  }
  function resolve(path) {
    if (!files.has(path + ".remap")) return path;
    const match = /^path="res:\/\/(.+)"$/m.exec(
      read(path + ".remap").toString(),
    );
    if (!match) throw new PackError("Unrecognized remap: " + path);
    return match[1];
  }
  return { files, read, resolve, engine, signature };
}

function translations(source, query) {
  const rows = [];
  for (const block of source.split(/\r?\n\s*\r?\n/)) {
    const fields = {};
    let key;
    for (const line of block.split(/\r?\n/)) {
      const field =
        /^(msgctxt|msgid_plural|msgid|msgstr(?:\[\d+\])?) (".*")$/.exec(line);
      if (field) {
        key = field[1];
        fields[key] = JSON.parse(field[2]);
      } else if (key && line.startsWith('"')) fields[key] += JSON.parse(line);
    }
    if (!fields.msgid) continue;
    const values = Object.values(fields).map((s) => s.toLowerCase());
    if (values.some((s) => s.includes(query)))
      rows.push({
        exact: values.includes(query),
        text: JSON.stringify(fields),
      });
  }
  return rows
    .sort((a, b) => Number(b.exact) - Number(a.exact))
    .map((row) => row.text);
}

function search(pack, query, context = 3) {
  const exactPaths = new Set();
  const paths = new Set();
  const values = new Set(), code = new Map(), errors = [];
  let failed = 0;
  const needle = query.toLowerCase();
  const pathNeedle = needle.replace(/^res:\/\//, "").replace(/\.gdc$/, ".gd");
  for (const name of pack.files.keys()) {
    if (name.startsWith(".godot/")) continue;
    const logical = name.replace(/\.(remap|import)$/, "");
    const searchablePath = logical.replace(/\.gdc$/, ".gd");
    const lowerPath = searchablePath.toLowerCase();
    const path = "res://" + searchablePath;
    if (lowerPath === pathNeedle)
      exactPaths.add(path);
    else if (pathNeedle && lowerPath.includes(pathNeedle))
      paths.add(path);
    try {
      if (name.endsWith(".tres.remap")) {
        const bytes = pack.read(pack.resolve(logical));
        if (bytes.toString("utf8").toLowerCase().includes(needle))
          values.add(path);
      } else if (name.endsWith(".gdc")) {
        const rows = scriptLines(pack.read(name));
        const hits = rows.filter((line) =>
          line.text.toLowerCase().includes(needle),
        );
        if (hits.length) {
          const index = rows.indexOf(hits[0]);
          code.set(path, {
            first: hits[0], count: hits.length,
            rows: rows.slice(Math.max(0, index - context), index + context + 1),
          });
        }
      }
    } catch (error) {
      if (!isPackError(error)) throw error;
      failed++;
      if (errors.length < 3) errors.push((name + ": " + error.message).slice(0, 500));
    }
  }
  // Merge sources before pagination, preserving exact paths first.
  const files = new Set([...exactPaths, ...paths, ...code.keys(), ...values]);
  const lines = Array.from(files, (path) => {
    const sources = [];
    if (exactPaths.has(path) || paths.has(path)) sources.push("path");
    if (values.has(path)) sources.push("serialized text or reference");
    const script = code.get(path);
    if (script && context) {
      const { first, count, rows } = script;
      sources.push("script: " + count + (count === 1 ? " matching line" : " matching lines"));
      const block = [path + ":" + first.number + " [" + sources.join(", ") + "]"];
      for (const row of rows)
        block.push((row === first ? "> " : "  ") + row.number + " | " + row.text);
      if (count > 1) block.push("NOTE: Showing the first of " + count + " matching lines.");
      return block.join("\n");
    }
    if (script) sources.push("script: " + script.count + " matching lines");
    const location = script ? ":" + script.first.number + " " + script.first.text.trim() : "";
    return path + location + " [" + sources.join(", ") + "]";
  });
  return {
    lines,
    partial: failed > 0,
    unread: failed ? { count: failed, errors } : undefined,
  };
}

function inspect(pack, q) {
  if (q.action === "translate") {
    const path = "localization/" + (q.locale || "zh").toLowerCase() + ".po";
    return {
      lines: translations(pack.read(path).toString(), q.query.toLowerCase()),
      note: "Source: res://" + path,
    };
  }
  if (q.action === "search" && !q.path) return search(pack, q.query, q.context);
  const path = q.path.replace(/^res:\/\//, "");
  let entry = pack.resolve(path);
  if (entry === path && !pack.files.has(path) && !pack.files.has(path + ".remap")) {
    if (path.endsWith(".gd") && pack.files.has(path + "c"))
      entry = path + "c";
    else
      throw Object.assign(new PackError("Pack has no entry: res://" + path), { code: "PACK_ENTRY_NOT_FOUND" });
  }
  if (!/\.(gd[c]?|tres|tscn|res|scn)$/.test(entry))
    throw new PackError("Choose a GDScript, resource or scene path.");
  const bytes = pack.read(entry);
  const note = "Source: res://" + path + " (pack entry " + entry + ")";
  const compiled = entry.endsWith(".gdc");
  if (compiled || entry.endsWith(".gd")) {
    let lines = compiled ? scriptLines(bytes) :
      bytes.toString().split(/\r?\n/).map((text, i) => ({ number: i + 1, text }));
    if (q.action === "search") {
      const needle = q.query.toLowerCase();
      const hits = [];
      lines.forEach((row, index) => {
        if (row.text.toLowerCase().includes(needle)) hits.push(index);
      });
      return { lines: hits, rows: lines, note: "Source: res://" + path };
    }
    const offset = q.offset ?? 1;
    let lineNote = "";
    if (lines.length) {
      const index = lines.findIndex(l => l.number >= offset);
      if (index < 0) return { lines: [], lastLine: lines.at(-1).number };
      lines = lines.slice(index);
      if (lines[0].number !== offset)
        lineNote = "\nNOTE: Source line " + offset + " is unavailable. Reading from line " + lines[0].number + ".";
    }
    return {
      sourceRows: lines,
      lines: lines.map((l) => l.number + " | " + l.text),
      note: note + (compiled ? ". Reconstructed tokens; comments and original spacing are unavailable." : "") + lineNote,
    };
  }
  let result = /\.(res|scn)$/.test(entry)
    ? resourceFields(bytes)
    : { lines: bytes.toString().split(/\r?\n/) };
  if (q.query)
    result.lines = result.lines.filter((l) =>
      l.toLowerCase().includes(q.query.toLowerCase()),
    );
  return { ...result, note };
}

const PAGE_BYTES = 32 * 1024;
const continuation = next => "More results: offset=" + next;

function pageText(result, q, source) {
  if (result.lastLine !== undefined) {
    return {
      header: ["WARN: Source line " + q.offset + " exceeds the last available line " + result.lastLine + ".",
        "NEXT: Use offset=" + result.lastLine + " or an earlier source line."],
      footer: [],
    };
  }
  const header = [(result.partial ? "PARTIAL: " : "PASS: ") + source];
  if (result.note) header.push(result.note);
  if (q.action === "search")
    header.push((q.path ? "Matching lines: " : "Matching files: ") + result.lines.length);
  const footer = [];
  if (result.unread)
    footer.push("NOTE: Could not read " + result.unread.count + " entries.",
      ...result.unread.errors, "NEXT: Check the listed entries. Search results may be incomplete.");
  else if (result.partial)
    footer.push("NEXT: Inspect a narrower resource or script. Some records could not be decoded.");
  return { header, footer };
}

function oversized(result, q, start) {
  const search = q.action === "search";
  const label = search ? "Search result" : result.sourceRows ? "Source line" :
    q.action === "translate" ? "Translation entry" : "Resource field";
  const number = result.sourceRows?.[start].number ?? start + 1;
  const next = result.sourceRows?.[start + 1]?.number ?? start + 2;
  const retry = search && (q.context ?? 3) > 0;
  let hint = retry ? "Retry with context=0." : "This is the last record.";
  if (start + 1 < result.lines.length) {
    const skip = "offset=" + next + " to skip this " + label.split(" ").at(-1) + ".";
    hint = (retry ? "Retry with context=0 or use " : "Use ") + skip;
  }
  return Object.assign(new PackError(label + " " + number + " exceeds the 32 KiB page budget.\nNEXT: " + hint),
    { code: "RECORD_TOO_LARGE" });
}

// Each hit adds only context rows not already included by a previous hit.
// Reserve both prefix bytes before deciding which hits fit on this page.
function scriptPage({ rows, lines }, start, limit, context = 3, fits) {
  const selected = new Set(), indices = [];
  let bytes = 0, end = 0;
  for (const hit of lines.slice(start, start + limit)) {
    const from = Math.max(end, hit - context);
    const to = Math.min(rows.length, hit + context + 1);
    for (let i = from; i < to; i++) {
      bytes += Buffer.byteLength(rows[i].number + " | " + rows[i].text) + 2;
      if (indices.length || i > from) bytes++;
    }
    if (!fits(bytes, selected.size + 1)) break;
    for (let i = from; i < to; i++) indices.push(i);
    selected.add(hit);
    end = to;
  }
  const page = indices.map(i =>
    (selected.has(i) ? "> " : "  ") + rows[i].number + " | " + rows[i].text,
  );
  return { page, count: selected.size };
}

function paginate(result, q, budget) {
  const start = result.sourceRows ? 0 : (q.offset ?? 1) - 1;
  const limit = q.limit ?? 45;
  function nextOffset(count) {
    const end = start + count;
    return end < result.lines.length ? result.sourceRows?.[end].number ?? end + 1 : null;
  }
  function fits(bytes, count) {
    const next = nextOffset(count);
    const hintBytes = next === null ? 0 : Buffer.byteLength(continuation(next)) + 1;
    if (bytes + hintBytes <= budget) return true;
    if (count === 1) throw oversized(result, q, start);
    return false;
  }
  if (result.rows) {
    const { page, count } = scriptPage(result, start, limit, q.context, fits);
    return { page, next: nextOffset(count) };
  }
  const page = [];
  let byteCount = 0;
  for (const line of result.lines.slice(start, start + limit)) {
    const bytes = Buffer.byteLength(line) + (page.length ? 1 : 0);
    if (!fits(byteCount + bytes, page.length + 1)) break;
    byteCount += bytes;
    page.push(line);
  }
  return { page, next: nextOffset(page.length) };
}

export function queryGame(gameDir, platform, q) {
  const mac = platform === "mac";
  const file = mac
    ? join(
        gameDir,
        "astrals_game.app/Contents/Resources/Attack of the Astrals.pck",
      )
    : join(gameDir, "astrals_game.pck");
  const target =
    !mac && !existsSync(file) ? join(gameDir, "astrals_game.exe") : file;
  const fd = openSync(target, "r");
  try {
    const pack = indexPack(fd);
    let build = "unavailable";
    if (basename(dirname(gameDir)).toLowerCase() === "common") {
      const manifest = join(
        dirname(dirname(gameDir)),
        "appmanifest_3991790.acf",
      );
      if (existsSync(manifest))
        build =
          /"buildid"\s+"(\d+)"/.exec(readFileSync(manifest, "utf8"))?.[1] ||
          build;
    }
    const result = inspect(pack, q);
    const source = basename(target);
    const { header, footer } = pageText(result, q, source);
    const overhead = [...header, ...footer].reduce((sum, line) => sum + Buffer.byteLength(line) + 1, 0);
    const { page, next } = paginate(result, q, PAGE_BYTES - overhead);
    const output = [...header, ...page];
    if (!page.length && result.lastLine === undefined)
      output.push(result.lines.length
        ? "NOTE: offset=" + q.offset + " is past the " + result.lines.length + " available results."
        : "No matching results on this page.");
    if (next !== null) output.push(continuation(next));
    const text = [...output, ...footer].join("\n");
    if (Buffer.byteLength(text) > PAGE_BYTES) throw new PackError("Pack section exceeds the inspection limit.");
    return {
      partial: !!result.partial,
      total: result.lines.length,
      note: result.note,
      lastLine: result.lastLine,
      unread: result.unread,
      page, next, source, text,
      provenance: { steamBuild: build, godotVersion: pack.engine, packIndex: pack.signature },
    };
  } finally {
    closeSync(fd);
  }
}

if (parentPort && workerData?.gameDir) {
  try {
    parentPort.postMessage({
      result: queryGame(
        workerData.gameDir,
        workerData.platform,
        workerData.query,
      ),
    });
  } catch (error) {
    if (!isPackError(error)) throw error;
    parentPort.postMessage({ error: error.message, code: error.code ?? "PACK_READ" });
  }
}
