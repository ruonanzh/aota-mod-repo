// SpellButton in build 27106769 uses hud_slot_sheet.png for both the paper and its binary clip mask.
// The 43x41 mask at (60,222) is stored aligned at (3,3) on the 48x48 transparent reference.
// The 54x54 paper at (54,270) contains the 48x48 icon at (3,3).
import { readFileSync } from "node:fs";
import { decodePng, encodePng, type PngImage } from "./art-png.ts";

const maskFile = new URL("../../reference/art-samples/scroll-interface/spell-icon-clip-aligned.png", import.meta.url);
const paperFile = new URL("../../reference/art-samples/scroll-interface/spell-slot-default.png", import.meta.url);

export function scrollMaskPng(): Buffer {
  return readFileSync(maskFile);
}

let mask: PngImage | undefined;

function alignedMask(icon: PngImage): PngImage {
  if (icon.width !== 48 || icon.height !== 48) throw new Error("Expected a 48x48 Scroll icon.");
  return mask ??= decodePng(scrollMaskPng());
}

export function scrollClipError(count: number): string {
  return `The Scroll button clips ${count} visible pixel(s).`;
}

export function clippedScrollPixels(icon: PngImage): number {
  const clip = alignedMask(icon);
  let clipped = 0;
  for (let alpha = 3; alpha < icon.rgba.length; alpha += 4) {
    if (icon.rgba[alpha] > 0 && clip.rgba[alpha] === 0) clipped++;
  }
  return clipped;
}

export function mountScroll(icon: PngImage): Buffer {
  const clip = alignedMask(icon);
  const paper = decodePng(readFileSync(paperFile));
  for (let y = 0; y < icon.height; y++) {
    for (let x = 0; x < icon.width; x++) {
      const src = 4 * (y * icon.width + x);
      const alpha = icon.rgba[src + 3];
      if (!alpha || !clip.rgba[src + 3]) continue;
      const dst = 4 * ((y + 3) * paper.width + x + 3);
      if (alpha === 255 || paper.rgba[dst + 3] === 0) {
        icon.rgba.copy(paper.rgba, dst, src, src + 4);
      } else {
        // A card may also show an unfinished icon with partial alpha on opaque paper.
        for (let c = 0; c < 3; c++) {
          paper.rgba[dst + c] = Math.round((icon.rgba[src + c] * alpha + paper.rgba[dst + c] * (255 - alpha)) / 255);
        }
      }
    }
  }
  return encodePng(paper);
}
