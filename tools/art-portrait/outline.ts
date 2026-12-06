// Close the visible silhouette on a binary-alpha image, including the canvas boundary.
import type { PngImage } from "../../.pi/lib/art-png.ts";

export type Rgb = readonly [number, number, number];

export function addOutline(source: PngImage, colour: Rgb, leaveCornersClear = false) {
  const { width, height, rgba } = source;
  const image: PngImage = { width, height, rgba: Buffer.from(rgba) };
  const ink = Buffer.from([...colour, 255]);
  let added = 0;
  let recoloured = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = 4 * (y * width + x);
      // Existing ink is already covered. Using it as a seed would thicken the outline on every run.
      if (rgba[at + 3] === 0 || rgba.subarray(at, at + 4).equals(ink)) continue;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          if (leaveCornersClear && (nx === 0 || nx === width - 1) && (ny === 0 || ny === height - 1)) continue;
          const neighbour = 4 * (ny * width + nx);
          if (image.rgba[neighbour + 3] !== 0) continue;
          ink.copy(image.rgba, neighbour);
          added++;
        }
      }
      // The outside stroke would be clipped here. Put that part of the stroke inside the canvas.
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        ink.copy(image.rgba, at);
        recoloured++;
      }
    }
  }
  return { image, added, recoloured };
}
