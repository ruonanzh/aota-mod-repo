// A layout can point several animation frames to the same source block and region.
import { checkDimensions, renderSprite } from "./grid.ts";

export function renderAtlas(sheet, layout) {
  const [width, height] = layout.sheet_size;
  checkDimensions(width, height);
  const rgba = Buffer.alloc(width * height * 4);
  const blocks = new Map(sheet.sprites.map((block) => [block.name, block]));
  const placed = new Map();
  const clips = Object.values(layout.animations);
  if (!clips.length) throw new Error("The atlas layout has no animation clips.");
  for (const clip of clips) {
    if (!Array.isArray(clip.frames) || clip.frames.length === 0) throw new Error("The animation clip has no frames.");
    for (const { region, source_block: name } of clip.frames) {
      const block = blocks.get(name);
      if (!block) throw new Error(`No grid block for atlas frame "${name}"`);
      if (!Array.isArray(region) || region.length !== 4 || !region.every(Number.isSafeInteger)) {
        throw new Error(`Invalid atlas region for "${name}"`);
      }
      const [x, y, w, h] = region;
      if (x < 0 || y < 0 || w !== block.width || h !== block.height || x + w > width || y + h > height) {
        throw new Error(`Atlas region does not fit its sheet or grid block: ${name}`);
      }
      const key = region.join(",");
      if (placed.get(key)?.name === name) continue;
      for (const prior of placed.values()) {
        if (x < prior.x + prior.w && prior.x < x + w && y < prior.y + prior.h && prior.y < y + h) {
          throw new Error(`Overlapping atlas regions for "${name}" and "${prior.name}"`);
        }
      }
      const frame = renderSprite(block, block.palette);
      for (let row = 0; row < h; row += 1) {
        frame.rgba.copy(rgba, 4 * ((y + row) * width + x), 4 * row * w, 4 * (row + 1) * w);
      }
      placed.set(key, { x, y, w, h, name });
    }
  }
  return { width, height, rgba };
}
