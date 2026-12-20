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

// Each hit adds only context rows not already included by a previous hit.
// Reserve both prefix bytes before deciding which hits fit on this page.
function scriptPage({ rows, lines }, start, limit, context = 3) {
  const selected = new Set(), indices = [];
  let bytes = 0, end = 0;
  for (const hit of lines.slice(start, start + limit)) {
    const from = Math.max(end, hit - context);
    const to = Math.min(rows.length, hit + context + 1);
    for (let i = from; i < to; i++) {
      bytes += Buffer.byteLength(rows[i].number + " | " + rows[i].text) + 2;
      if (indices.length || i > from) bytes++;
    }
    if (bytes > 32 * 1024) {
      if (!selected.size) throw new PackError("Pack section exceeds the inspection limit.");
      break;
    }
    for (let i = from; i < to; i++) indices.push(i);
    selected.add(hit);
    end = to;
  }
  const page = indices.map(i =>
    (selected.has(i) ? "> " : "  ") + rows[i].number + " | " + rows[i].text,
  );
  return { page, count: selected.size };
}

function paginate(result, q) {
  const start = result.sourceRows ? 0 : (q.offset ?? 1) - 1;
  const limit = q.limit ?? 45;
  if (result.rows) {
    const { page, count } = scriptPage(result, start, limit, q.context);
    return { page, next: start + count < result.lines.length ? start + count + 1 : null };
  }
  const page = [];
  let byteCount = 0;
  for (const line of result.lines.slice(start, start + limit)) {
    const bytes = Buffer.byteLength(line) + (page.length ? 1 : 0);
    if (byteCount + bytes > 32 * 1024) {
      if (!page.length) throw new PackError("Pack section exceeds the inspection limit.");
      break;
    }
    byteCount += bytes;
    page.push(line);
  }
  const end = start + page.length;
  return {
    page,
    next: end < result.lines.length ? result.sourceRows?.[end].number ?? end + 1 : null,
  };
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
    return {
      partial: !!result.partial,
      total: result.lines.length,
      note: result.note,
      lastLine: result.lastLine,
      unread: result.unread,
      ...paginate(result, q),
      source: basename(target),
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
