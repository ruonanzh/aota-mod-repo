// Adapted from probably-stolen-mod-repo at 54bf2b5.
import { crc32, deflateSync, inflateSync } from "node:zlib";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const PNG_MAX_DIMENSION = 0x7fff_ffff;
export const MAX_IMAGE_PIXELS = 16_777_216;

export function checkDimensions(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > MAX_IMAGE_PIXELS)
    throw new Error(`invalid or excessive PNG dimensions ${width}x${height}`);
}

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
  colorType: 2 | 3 | 6;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const body = Buffer.concat([head.subarray(4), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head, data, tail]);
}

function rgbaHeader(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return header;
}

function compressRgba({ width, height, rgba }: PngImage): Buffer {
  checkDimensions(width, height);
  const stride = width * 4;
  if (rgba.length !== height * stride) throw new Error("unexpected RGBA buffer length");
  const scanlines = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) rgba.copy(scanlines, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return deflateSync(scanlines, { level: 9 });
}

export function encodePng(image: PngImage): Buffer {
  const compressed = compressRgba(image);
  return Buffer.concat([
    PNG_SIG,
    chunk("IHDR", rgbaHeader(image.width, image.height)),
    chunk("IDAT", compressed),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export function encodeApng(
  frames: readonly { image: PngImage; delay: readonly [numerator: number, denominator: number] }[],
  loop: boolean,
): Buffer {
  if (!frames.length) throw new Error("an animated PNG requires at least one frame");
  const { width, height } = frames[0].image;
  checkDimensions(width, height);
  const animation = Buffer.alloc(8);
  animation.writeUInt32BE(frames.length, 0);
  animation.writeUInt32BE(loop ? 0 : 1, 4);
  const parts = [PNG_SIG, chunk("IHDR", rgbaHeader(width, height)), chunk("acTL", animation)];
  let sequence = 0;
  for (const { image, delay } of frames) {
    if (image.width !== width || image.height !== height) throw new Error("animated PNG frames must share a canvas");
    const first = sequence === 0;
    const control = Buffer.alloc(26);
    control.writeUInt32BE(sequence++, 0);
    control.writeUInt32BE(width, 4);
    control.writeUInt32BE(height, 8);
    control.writeUInt16BE(delay[0], 20);
    control.writeUInt16BE(delay[1], 22);
    // Each full-canvas frame replaces the previous one, including transparent pixels.
    parts.push(chunk("fcTL", control));
    const compressed = compressRgba(image);
    if (first) {
      parts.push(chunk("IDAT", compressed));
    } else {
      const index = Buffer.alloc(4);
      index.writeUInt32BE(sequence++, 0);
      parts.push(chunk("fdAT", Buffer.concat([index, compressed])));
    }
  }
  parts.push(chunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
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
  let palette: Buffer | undefined, transparency: Buffer | undefined;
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
    else if (type === "PLTE") palette = data;
    else if (type === "tRNS") transparency = data;
    else if (type === "IEND") break;
    at += 12 + len;
  }
  if (!ihdr) throw new Error("no IHDR");
  const { width, height, bitDepth, colorType, interlace } = ihdr;
  checkDimensions(width, height);
  if (interlace) throw new Error("interlaced PNG is not supported");
  if (colorType !== 6 && colorType !== 2 && colorType !== 3) {
    throw new Error(`only RGB, RGBA and indexed PNG are supported, got colorType ${colorType}`);
  }
  if (colorType === 3 ? ![1, 2, 4, 8].includes(bitDepth) : bitDepth !== 8) {
    throw new Error(`unsupported bit depth ${bitDepth} for PNG colorType ${colorType}`);
  }
  if (idat.length === 0) throw new Error("no IDAT");

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const bpp = Math.ceil(channels * bitDepth / 8);
  const stride = Math.ceil(width * channels * bitDepth / 8);
  const expected = height * (stride + 1);
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected });
  } catch {
    throw new Error("unexpected PNG data length");
  }
  if (raw.length !== expected) throw new Error("unexpected PNG data length");
  const out = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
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

  if (colorType === 3) {
    const entries = (palette?.length ?? 0) / 3;
    if (!palette || !Number.isInteger(entries) || entries < 1 || entries > 2 ** bitDepth) throw new Error("invalid indexed PNG palette");
    if (transparency && transparency.length > entries) throw new Error("invalid indexed PNG transparency table");
    const rgba = Buffer.alloc(width * height * 4);
    const mask = (1 << bitDepth) - 1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = x * bitDepth;
        const packed = out[y * stride + Math.floor(bit / 8)];
        const index = (packed >> (8 - bitDepth - bit % 8)) & mask;
        if (index >= entries) throw new Error("indexed PNG pixel uses an undefined palette entry");
        const pixel = (y * width + x) * 4;
        palette.copy(rgba, pixel, index * 3, index * 3 + 3);
        rgba[pixel + 3] = transparency?.[index] ?? 255;
      }
    }
    return { width, height, colorType, rgba };
  }

  if (colorType === 6) return { width, height, colorType, rgba: out };
  if (transparency && transparency.length !== 6) throw new Error("invalid RGB PNG transparency key");
  const key = transparency && [transparency.readUInt16BE(0), transparency.readUInt16BE(2), transparency.readUInt16BE(4)];
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, j = 0; i < out.length; i += 3, j += 4) {
    rgba[j] = out[i];
    rgba[j + 1] = out[i + 1];
    rgba[j + 2] = out[i + 2];
    rgba[j + 3] = key && key[0] === out[i] && key[1] === out[i + 1] && key[2] === out[i + 2] ? 0 : 255;
  }
  return { width, height, colorType, rgba };
}
