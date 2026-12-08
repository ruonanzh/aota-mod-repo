// Read image headers without decoding or re-encoding the original image bytes.
export function referenceFormat(bytes: Buffer): "png" | "jpeg" | "webp" {
  if (bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a) return "png";
  if (bytes.length >= 4 && bytes.readUInt16BE(0) === 0xffd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  throw new Error("INVALID_PLAYER_REF");
}

export function jpegDimensions(bytes: Buffer): [number, number] {
  let offset = 2; // Start after SOI. Skip length-prefixed segments until a start-of-frame marker.
  while (offset < bytes.length && bytes[offset] === 0xff) {
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const size = bytes.readUInt16BE(offset);
    if (size < 2 || offset + size > bytes.length) break;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (size < 8 || !bytes[offset + 7] || size !== 8 + 3 * bytes[offset + 7]) break;
      return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)];
    }
    offset += size;
  }
  throw new Error("INVALID_PLAYER_REF");
}

export function webpDimensions(bytes: Buffer): [number, number] {
  if (bytes.length < 20 || bytes.readUInt32LE(4) + 8 !== bytes.length) throw new Error("INVALID_PLAYER_REF");
  const size = bytes.readUInt32LE(16);
  if (20 + size + (size % 2) > bytes.length) throw new Error("INVALID_PLAYER_REF");
  switch (bytes.toString("latin1", 12, 16)) {
    case "VP8 ":
      if (size >= 10 && bytes.readUIntBE(23, 3) === 0x9d012a)
        return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
      break;
    case "VP8L":
      if (size >= 5 && bytes[20] === 0x2f) {
        const bits = bytes.readUInt32LE(21);
        return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
      }
      break;
    case "VP8X":
      if (size === 10 && bytes.length > 30)
        return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  }
  throw new Error("INVALID_PLAYER_REF");
}
