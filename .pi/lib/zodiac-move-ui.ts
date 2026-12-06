import { readFileSync } from "node:fs";
import { decodePng, encodePng, type PngImage } from "./art-png.ts";

const plateFile = new URL("../../reference/art-samples/hud-frame/216-54-54-54.png", import.meta.url);
const iconSize = 48;
const offset = 3;

// In build 27106769, the normal skill button clips with hud_slot_sheet.png at
// (216,0,54,54). These symmetric row insets describe the mask at the icon's offset.
const inset = [19, 17, 15, 13, 12, 11, 10, 9, 9, 8, 8, 7, 7, 6, 6, 6, 6, 6];
const mask = Buffer.alloc(iconSize * iconSize * 4);
for (let y = 0; y < iconSize; y++) {
  const start = inset[Math.min(y, iconSize - 1 - y) - 6];
  if (start !== undefined) mask.fill(255, 4 * (y * iconSize + start), 4 * ((y + 1) * iconSize - start));
}

export function zodiacMoveMaskPng(): Buffer {
  return encodePng({ width: iconSize, height: iconSize, rgba: mask });
}

function checkSize(icon: PngImage) {
  if (icon.width !== iconSize || icon.height !== iconSize) throw new Error("Expected a 48x48 Zodiac Move icon.");
}

export function clippedZodiacMovePixels(icon: PngImage): number {
  checkSize(icon);
  let clipped = 0;
  for (let alpha = 3; alpha < mask.length; alpha += 4) {
    if (icon.rgba[alpha] && !mask[alpha]) clipped++;
  }
  return clipped;
}

export function mountZodiacMove(icon: PngImage): Buffer {
  checkSize(icon);
  const plate = decodePng(readFileSync(plateFile));
  for (let y = 0; y < iconSize; y++) {
    for (let x = 0; x < iconSize; x++) {
      const src = 4 * (y * iconSize + x);
      const alpha = icon.rgba[src + 3];
      if (!alpha || !mask[src + 3]) continue;
      const dst = 4 * ((y + offset) * plate.width + x + offset);
      // All pixels within the mask lie over opaque button art.
      for (let channel = 0; channel < 3; channel++) {
        plate.rgba[dst + channel] = Math.round((icon.rgba[src + channel] * alpha + plate.rgba[dst + channel] * (255 - alpha)) / 255);
      }
    }
  }
  return encodePng(plate);
}
