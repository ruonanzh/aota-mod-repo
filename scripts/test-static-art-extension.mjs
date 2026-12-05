import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import register from "../.pi/extensions/generate-2d-asset.ts";

test("the registered tool lists a same-slot reference in agent-visible content without Meshy credentials", async () => {
  const tools = [];
  register({ registerTool: tool => tools.push(tool) });
  assert.deepEqual(tools.map(tool => tool.name), ["generate_2d_asset"]);
  const ctx = {
    cwd: resolve(import.meta.dirname, ".."),
    sessionManager: { getEntries: () => [] },
  };
  const result = await tools[0].execute("refs", { action: "refs", type: "upgrade" }, undefined, undefined, ctx);
  assert.equal(result.details.ok, true);
  assert.match(result.content[0].text, /^PASS/);
  assert.match(result.content[0].text, /upgrade-leader\/chivalry\.png/);
  assert.match(result.content[0].text, /1024/);
});

test("a transparent Move can discover its reference before the player supplies a palette", async () => {
  let tool;
  register({ registerTool: definition => { tool = definition; } });
  const result = await tool.execute("refs", { action: "refs", type: "champion_move" }, undefined, undefined, {
    cwd: resolve(import.meta.dirname, ".."),
    sessionManager: { getEntries: () => [] },
  });
  assert.equal(result.details.suggestedChromaKey, "#ff00ff");
  assert.match(result.content[0].text, /SKILL_GLADIATOR_SKILL/);
});
