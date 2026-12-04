// Adapted from probably-stolen-mod-repo at 54bf2b5.
import { inflateSync } from "node:zlib";
import { checkDimensions } from "../../tools/art-grid/grid.ts";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const PNG_MAX_DIMENSION = 0x7fff_ffff;

export interface PngSize {
  width: number;
  height: number;
}

export interface PngImage {
  width: number;
  height: number;
  rgba: Buffer;
}

export interface DecodedPng extends PngImage {
  colorType: 2 | 6;
}

export function readPngSize(buf: Buffer): PngSize {
  if (!buf.subarray(0, 8).equals(PNG_SIG)) throw new Error("not a PNG");
  if (buf.length < 8 + 8) throw new Error("truncated PNG header");
  if (buf.toString("ascii", 12, 16) !== "IHDR") throw new Error("missing IHDR");
  const length = buf.readUInt32BE(8);
  if (length !== 13) throw new Error("invalid IHDR");
  if (buf.length < 8 + 8 + length + 4) throw new Error("truncated PNG header");
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width < 1 || height < 1 || width > PNG_MAX_DIMENSION || height > PNG_MAX_DIMENSION) {
    throw new Error(`invalid PNG dimensions ${width}x${height}`);
  }
  return { width, height };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePng(buf: Buffer): DecodedPng {
  if (!buf.subarray(0, 8).equals(PNG_SIG)) throw new Error("not a PNG");
  let at = 8;
  let ihdr: { width: number; height: number; bitDepth: number; colorType: number; interlace: number } | null = null;
  const idat: Buffer[] = [];
  while (at + 12 <= buf.length) {
    const len = buf.readUInt32BE(at);
    if (at + 12 + len > buf.length) throw new Error("truncated PNG chunk");
    const type = buf.toString("ascii", at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") {
      if (data.length !== 13) throw new Error("invalid IHDR");
      ihdr = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data[8],
        colorType: data[9],
        interlace: data[12],
      };
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    at += 12 + len;
  }
  if (!ihdr) throw new Error("no IHDR");
  checkDimensions(ihdr.width, ihdr.height);
  if (ihdr.bitDepth !== 8) throw new Error(`only 8-bit PNG is supported, got ${ihdr.bitDepth}`);
  if (ihdr.interlace) throw new Error("interlaced PNG is not supported");
  if (ihdr.colorType !== 6 && ihdr.colorType !== 2) throw new Error(`only RGB and RGBA are supported, got colorType ${ihdr.colorType}`);
  if (idat.length === 0) throw new Error("no IDAT");

  const bpp = ihdr.colorType === 6 ? 4 : 3;
  const stride = ihdr.width * bpp;
  const expected = ihdr.height * (stride + 1);
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected });
  } catch {
    throw new Error("unexpected PNG data length");
  }
  if (raw.length !== expected) throw new Error("unexpected PNG data length");
  const out = Buffer.alloc(ihdr.height * stride);
  let pos = 0;
  for (let y = 0; y < ihdr.height; y += 1) {
    const filter = raw[pos++];
    const row = raw.subarray(pos, pos + stride);
    pos += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= bpp ? prev[x - bpp] : 0;
      let value = row[x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) value += paeth(a, b, c);
      else if (filter !== 0) throw new Error(`unknown row filter ${filter}`);
      cur[x] = value & 0xff;
    }
  }

  const rgba = Buffer.alloc(ihdr.width * ihdr.height * 4);
  for (let i = 0, j = 0; i < out.length; i += bpp, j += 4) {
    rgba[j] = out[i];
    rgba[j + 1] = out[i + 1];
    rgba[j + 2] = out[i + 2];
    rgba[j + 3] = bpp === 4 ? out[i + 3] : 255;
  }
  return { width: ihdr.width, height: ihdr.height, colorType: ihdr.colorType === 6 ? 6 : 2, rgba };
}
