import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import register from "../.pi/extensions/generate-2d-asset.ts";

test("the registered tool lets a mod session choose a battle template and see release page requirements", async () => {
  let tool;
  register({ registerTool: definition => { tool = definition; } });
  const ctx = { cwd: resolve(import.meta.dirname, ".."), sessionManager: { getEntries: () => [] } };
  const run = options => tool.execute("refs", { action: "refs", type: "battle", ...options }, undefined, undefined, ctx);
  const catalog = await run({});
  for (const id of ["gladiator", "hunter", "sorcerer"]) assert.match(catalog.content[0].text, new RegExp(id));
  const page = await run({ template: "hunter", page: 2, clips: ["release_forward"] });
  assert.equal(page.details.ok, true);
  assert.match(page.content[0].text, /hunter\/page-03\.png/);
  assert.match(page.content[0].text, /release_forward/);
  assert.match(page.content[0].text, /0,\s*1,\s*2/);
});
