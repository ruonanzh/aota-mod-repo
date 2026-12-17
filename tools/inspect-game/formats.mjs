// Godot 4.7 tokenizer buffer v101 and binary resource v6.
// Format definitions: gdscript_tokenizer_buffer.cpp and core/io/resource_format_binary.cpp.
import { zstdDecompressSync } from "node:zlib";

export class PackError extends Error {}

export class Reader {
  constructor(buffer) {
    this.buffer = buffer;
    this.pos = 0;
  }
  bytes(n) {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.buffer.length - this.pos)
      throw new PackError("Truncated game data.");
    const value = this.buffer.subarray(this.pos, this.pos + n);
    this.pos += n;
    return value;
  }
  u32() {
    return this.bytes(4).readUInt32LE();
  }
  u64() {
    const value = Number(this.bytes(8).readBigUInt64LE());
    if (!Number.isSafeInteger(value)) throw new PackError("Invalid game data offset.");
    return value;
  }
  string(length = this.u32()) {
    return this.bytes(length).toString("utf8").replace(/\0+$/, "");
  }
  list(length, read) {
    if (length > 100000 || length > this.buffer.length - this.pos)
      throw new PackError("Unsupported collection size.");
    return Array.from({ length }, read);
  }
}

const symbols = (
  "_ @ id literal < <= > >= == != and or not && || ! & | ~ ^ << >> + - * ** / % = += -= *= **= /= %= <<= >>= &= |= ^= " +
  "if elif else for while break continue pass return match when as assert await breakpoint class class_name const enum extends func in is " +
  "namespace preload self signal static super trait var void yield [ ] { } ( ) , ; . .. ... : $ -> _ newline indent dedent PI TAU INF NAN conflict ` ? error eof"
).split(" ");

function scriptConstant(r) {
  const flags = r.u32(),
    type = flags & 255,
    wide = Boolean(flags & 65536);
  switch (type) {
    case 0:
      return "null";
    case 1:
      return String(Boolean(r.u32()));
    case 2:
      return String(
        wide ? r.bytes(8).readBigInt64LE() : r.bytes(4).readInt32LE(),
      );
    case 3:
      return String(
        wide ? r.bytes(8).readDoubleLE() : r.bytes(4).readFloatLE(),
      );
    case 4:
    case 21: {
      const size = r.u32(),
        text = r.string(size);
      r.bytes((4 - (size % 4)) % 4);
      return (type === 21 ? "&" : "") + JSON.stringify(text);
    }
    case 22: {
      const names = r.u32() & 0x7fffffff,
        subnames = r.u32(),
        absolute = r.u32() & 1;
      const strings = r.list(names + subnames, () => {
        const n = r.u32(),
          value = r.string(n);
        r.bytes((4 - (n % 4)) % 4);
        return value;
      });
      const suffix = strings.slice(names);
      return (
        "^" +
        JSON.stringify(
          (absolute ? "/" : "") +
            strings.slice(0, names).join("/") +
            (suffix.length ? ":" + suffix.join(":") : ""),
        )
      );
    }
    default:
      throw new PackError("Unsupported GDScript constant type " + type);
  }
}

export function scriptLines(bytes) {
  const header = new Reader(bytes);
  if (header.string(4) !== "GDSC" || header.u32() !== 101)
    throw new PackError("Unsupported GDScript tokenizer version.");
  const size = header.u32();
  if (size > 16 * 1024 * 1024)
    throw new PackError("Script exceeds the inspection limit.");
  const payload = bytes.subarray(12);
  let decoded = payload;
  if (size) {
    try {
      decoded = zstdDecompressSync(payload, { maxOutputLength: size });
    } catch (error) {
      if (error.code?.startsWith("ZSTD_error_") || error.code === "ERR_BUFFER_TOO_LARGE")
        throw new PackError(error.message);
      throw error;
    }
  }
  const r = new Reader(decoded);
  if (size && r.buffer.length !== size)
    throw new PackError("Incomplete GDScript payload.");
  const idCount = r.u32(),
    constCount = r.u32(),
    breaks = r.u32(),
    count = r.u32();
  const ids = r.list(idCount, () =>
    r
      .list(r.u32(), () => String.fromCodePoint((r.u32() ^ 0xb6b6b6b6) >>> 0))
      .join(""),
  );
  const constants = r.list(constCount, () => scriptConstant(r));
  r.bytes(breaks * 8);
  const columns = new Map(r.list(breaks, () => [r.u32(), r.u32()]));
  const lines = [];
  let previous = "",
    line = null;
  for (let i = 0; i < count; i++) {
    const token = r.buffer[r.pos] & 128 ? r.u32() : r.bytes(1)[0];
    const type = token & 127,
      index = token >>> 8,
      number = r.u32();
    const value =
      type === 1 || type === 2
        ? ids[index]
        : type === 3
          ? constants[index]
          : symbols[type];
    if (value === undefined) throw new PackError("Unknown script token.");
    if (line?.number !== number) {
      line = {
        number,
        text: " ".repeat(Math.min(120, Math.max(0, (columns.get(i) || 1) - 1))),
      };
      lines.push(line);
      previous = "";
    }
    const attach =
      [")", "]", "}", ",", ":", ".", ";"].includes(value) ||
      ["(", "[", "{", ".", "$"].includes(previous) ||
      (value === "=" && previous === ":") ||
      (value === "[" && /^[a-zA-Z_]/.test(previous)) ||
      (value === "(" &&
        /^[\w@]/.test(previous) &&
        !["if", "return", "and", "or", "not", "while"].includes(previous));
    line.text += (previous && !attach ? " " : "") + value;
    previous = value;
  }
  if (r.pos !== r.buffer.length)
    throw new PackError("Unexpected script data after token stream.");
  return lines;
}

export function resourceFields(bytes) {
  const r = new Reader(bytes);
  if (r.string(4) !== "RSRC" || r.u32() !== 0)
    throw new PackError("Unsupported binary resource header.");
  r.bytes(12);
  if (r.u32() !== 6) throw new PackError("Unsupported binary resource version.");
  const baseType = r.string();
  r.bytes(8);
  const flags = r.u32();
  r.bytes(8);
  const scriptClass = flags & 8 ? r.string() : baseType;
  r.bytes(44);
  const strings = r.list(r.u32(), () => r.string());
  const externals = r.list(r.u32(), () => {
    r.string();
    const path = r.string();
    if (flags & 2) r.bytes(8);
    return path;
  });
  const internals = r.list(r.u32(), () => ({
    name: r.string(),
    offset: r.u64(),
  }));
  const name = () => {
    const index = r.u32();
    if (index >>> 31) return r.string(index & 0x7fffffff);
    if (index >= strings.length)
      throw new PackError("Invalid resource property reference.");
    return strings[index];
  };
  function variant(depth = 0) {
    if (depth > 32) throw new PackError("Nested resource exceeds reader depth.");
    const type = r.u32();
    switch (type) {
      case 1:
        return null;
      case 2:
        return Boolean(r.u32());
      case 3:
        return r.bytes(4).readInt32LE();
      case 4:
        return r.bytes(4).readFloatLE();
      case 5:
      case 44:
        return r.string();
      case 40:
        return r.bytes(8).readBigInt64LE().toString();
      case 41:
        return r.bytes(8).readDoubleLE();
      case 22: {
        const names = r.bytes(2).readUInt16LE();
        const flags = r.bytes(2).readUInt16LE();
        const path = r.list(names, name).join("/");
        const properties = r.list(flags & 0x7fff, name);
        return (flags & 0x8000 ? "/" : "") + [path, ...properties].join(":");
      }
      case 24: {
        const kind = r.u32();
        if (kind === 0) return null;
        if (kind === 2 || kind === 3) {
          const index = r.u32(),
            path = kind === 2 ? internals[index]?.name : externals[index];
          if (path === undefined) throw new PackError("Invalid resource link.");
          return path;
        }
        throw new PackError("Unsupported object reference " + kind);
      }
      case 26:
        return r.list(r.u32() & 0x7fffffff, () => [
          variant(depth + 1),
          variant(depth + 1),
        ]);
      case 30:
        return r.list(r.u32() & 0x7fffffff, () => variant(depth + 1));
      case 34:
        return r.list(r.u32(), () => r.string());
      default: {
        const dimensions = {
          10: 2,
          11: 4,
          12: 3,
          13: 4,
          14: 4,
          15: 6,
          16: 9,
          17: 12,
          18: 6,
          20: 4,
          45: 2,
          46: 4,
          47: 3,
          50: 4,
          51: 4,
          52: 16,
        };
        if (dimensions[type])
          return r.list(dimensions[type], () => {
            if ([45, 46, 47, 51].includes(type))
              return r.bytes(4).readInt32LE();
            return flags & 4 && type !== 20
              ? r.bytes(8).readDoubleLE()
              : r.bytes(4).readFloatLE();
          });
        const sizes = {
          31: 1,
          32: 4,
          33: 4,
          35: 12,
          36: 16,
          37: 8,
          48: 8,
          49: 8,
          53: 16,
        };
        if (sizes[type]) {
          const count = r.u32(),
            length = count * sizes[type];
          r.bytes(length + (type === 31 ? (4 - (length % 4)) % 4 : 0));
          return "<packed array: " + count + " entries>";
        }
        throw new PackError("Unsupported resource property type " + type);
      }
    }
  }
  const lines = ["class " + scriptClass];
  let partial = false;
  for (const item of internals) {
    r.pos = item.offset;
    const type = r.string(),
      count = r.u32();
    lines.push(item.name + " (" + type + ")");
    try {
      for (let i = 0; i < count; i++) {
        const key = name(),
          value = variant();
        lines.push(key + " = " + JSON.stringify(value));
      }
    } catch (error) {
      if (!(error instanceof PackError)) throw error;
      partial = true;
      lines.push("[remaining properties unread: " + error.message + "]");
    }
  }
  return { lines, partial };
}
