import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { decodePng } from "../.pi/lib/art-png.ts";
import { loadBattleCatalog, loadBattlePage } from "../.pi/lib/battle-art.ts";

const root = resolve(import.meta.dirname, "..");
const releaseFrameCounts = { gladiator: 5, hunter: 14, sorcerer: 12, bastion: 6 };
const clips = ["idle", "cast", "release", "dash", "damage", "mitigate", "dead"];

function clipTimeline(template, name) {
  const { fps, loop, frames } = template.clips[name];
  return {
    fps,
    loop,
    frames: frames.map(({ slot, weight }) => ({ region: template.slots[slot].source_region, weight })),
  };
}

test("the 4x4 references preserve the seven game clip timelines and the common ground origin", async () => {
  const [catalog, legacy] = await Promise.all([loadBattleCatalog(root, "4x4"), loadBattleCatalog(root)]);
  assert.deepEqual(catalog.layout, { sheet: [1536, 1024], columns: 4, rows: 4, cell: [384, 256], order: "row-major" });
  assert.deepEqual(catalog.default_by_motion, {
    melee: "gladiator_4x4", bow: "hunter_4x4", spellcasting: "sorcerer_4x4", shield: "bastion_4x4",
  });
  assert.equal(catalog.steam_build, legacy.steam_build);
  assert.equal(catalog.pack_index, legacy.pack_index);
  assert.deepEqual(Object.keys(catalog.templates), Object.keys(releaseFrameCounts).map((id) => `${id}_4x4`));
  assert.equal(Object.keys(legacy.templates).length, 12);

  for (const [id, releaseCount] of Object.entries(releaseFrameCounts)) {
    const newId = `${id}_4x4`;
    const template = catalog.templates[newId];
    const original = legacy.templates[id];
    assert.equal(template.scale, 4, newId);
    assert.equal(template.id, newId);
    assert.equal(template.name, original.name_zh);
    assert.ok(template.role && template.attackStyle && template.motion, newId);
    assert.deepEqual(template.pages, [`${newId}/page-01.png`, `${newId}/page-02.png`]);
    assert.equal(template.release_register_frame, original.release_register_frame, newId);
    assert.equal(template.clips.release_forward.frames.length, releaseCount, newId);
    const names = clips.map((name) => `${name}_forward`).sort();
    assert.deepEqual(Object.keys(template.clips).sort(), names, newId);
    for (const name of names) {
      assert.deepEqual(clipTimeline(template, name), clipTimeline(original, name), `${newId} ${name}`);
    }

    const [cellWidth, cellHeight] = catalog.layout.cell;
    const [groundX, groundY] = template.ground_origin;
    for (const { cell, reference_crop: [x, y] } of template.slots) {
      assert.deepEqual([
        x - (cell % 4) * cellWidth + groundX * template.scale,
        y - Math.floor(cell / 4) * cellHeight + groundY * template.scale,
      ], [192, 152], `${newId} cell ${cell}`);
    }
  }
});

test("every release playback cell reserves the same patch for the single cue star", async () => {
  const catalog = await loadBattleCatalog(root, "4x4");
  for (const [id, template] of Object.entries(catalog.templates)) {
    for (const [pageIndex, file] of template.pages.entries()) {
      const { path, png } = await loadBattlePage(root, id, pageIndex);
      assert.equal(path, `reference/animation-templates/${file}`);
      const { width, height, rgba } = decodePng(png);
      assert.deepEqual([width, height], catalog.layout.sheet, file);
      if (pageIndex !== 0) continue;
      for (let cell = 0; cell < template.clips.release_forward.frames.length; cell++) {
        const left = (cell % 4) * 384 + 328;
        const top = Math.floor(cell / 4) * 256 + 204;
        const colors = new Set();
        for (let y = top; y < top + 36; y++) {
          for (let x = left; x < left + 36; x++) colors.add(rgba.readUInt32BE((y * width + x) * 4));
        }
        const expected = cell === template.release_register_frame ? [0xffffffff, 0xc32c21ff] : [0xffffffff];
        assert.deepEqual(colors, new Set(expected), `${id} cell ${cell}`);
      }
    }
  }
});
