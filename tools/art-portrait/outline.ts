// Four-neighbour external outline from probably-stolen-mod-repo at 54bf2b5.
import type { PngImage } from "../../.pi/lib/art-png.ts";

export type Rgb = readonly [number, number, number];

export interface OutlineResult {
  image: PngImage;
  drawn: number;
}

const CLEAR = 0;
const OPAQUE = 255;

function hasOpaqueNeighbour(rgba: Buffer, width: number, height: number, x: number, y: number): boolean {
  if (x > 0 && rgba[(y * width + x - 1) * 4 + 3] === OPAQUE) return true;
  if (x + 1 < width && rgba[(y * width + x + 1) * 4 + 3] === OPAQUE) return true;
  if (y > 0 && rgba[((y - 1) * width + x) * 4 + 3] === OPAQUE) return true;
  if (y + 1 < height && rgba[((y + 1) * width + x) * 4 + 3] === OPAQUE) return true;
  return false;
}

function paint(out: Buffer, width: number, x: number, y: number, colour: Rgb): void {
  const at = (y * width + x) * 4;
  out[at] = colour[0];
  out[at + 1] = colour[1];
  out[at + 2] = colour[2];
  out[at + 3] = OPAQUE;
}

export function addOutline(img: PngImage, colour: Rgb): OutlineResult {
  const { width, height } = img;
  const source = img.rgba;
  const image: PngImage = { width, height, rgba: Buffer.from(source) };
  let drawn = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (source[(y * width + x) * 4 + 3] !== CLEAR) continue;
      if (!hasOpaqueNeighbour(source, width, height, x, y)) continue;
      paint(image.rgba, width, x, y, colour);
      drawn += 1;
    }
  }
  return { image, drawn };
}
