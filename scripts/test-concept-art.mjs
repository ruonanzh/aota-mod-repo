import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import register from "../.pi/extensions/generate-concept-art.ts";

const png = readFileSync(resolve(import.meta.dirname, "../reference/lantern-courier-grid/portrait.png"));
function fixture(t, approve = true) {
  const root = mkdtempSync(join(tmpdir(), "aota-concept-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const modDir = join("your_mods", "sample");
  mkdirSync(join(root, modDir), { recursive: true });
  let def;
  register({ registerTool: (tool) => { def = tool; }, getSettings: () => ({ tripo: { region: "cn", confirmBeforeUse: true } }) });
  const events = { posts: 0, status: 0, downloads: 0, confirms: 0, breakImage: false };
  const ctx = {
    cwd: root, hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: join(root, modDir) } }] },
    modelRegistry: { getApiKeyForProvider: async (provider) => { assert.equal(provider, "tripo-cn"); return "test-fixture"; } },
    ui: { confirm: async () => { events.confirms++; return approve; } },
  };
  const apiResult = (data) => Response.json({ code: 0, data });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === "https://openapi.tripo3d.com/v3/generation/text-to-image") {
      assert.equal(init.method, "POST");
      assert.equal(JSON.parse(init.body).prompt, "a lantern courier");
      events.posts++; return apiResult({ task_id: "fixture-123" });
    }
    if (url === "https://openapi.tripo3d.com/v3/tasks/fixture-123") {
      events.status++; events.onStatus?.(); return apiResult({ status: "success", output: { image: "https://cdn.example.test/a.png" } });
    }
    if (url === "https://cdn.example.test/a.png") {
      assert.equal(new Headers(init.headers).get("Authorization"), null);
      events.downloads++; return new Response(events.breakImage ? png.subarray(0, 34) : png);
    }
    throw new Error("Unexpected URL " + url);
  });
  return { root, ctx, events, call: (args, signal) => def.execute("test", { modDir, name: "design", ...args }, signal, undefined, ctx) };
}

test("one paid submission per preview, interrupted download and recovery preserve the original", async (t) => {
  const { call, root, events } = fixture(t);
  events.breakImage = true;
  const simultaneous = await Promise.all([call({ prompt: "a lantern courier" }), call({ prompt: "a lantern courier" })]);
  assert.equal(events.posts, 1);
  assert(simultaneous.every((r) => !r.details.ok));
  assert(simultaneous.some((r) => r.content[0].text.includes("fixture-123")));
  assert.equal(readFileSync(join(root, "your_mods/sample/.preview/concept-design/task.txt"), "utf8").trim(), "fixture-123");
  events.breakImage = false;
  const before = events.confirms;
  const done = await call({ taskId: "fixture-123" });
  assert.equal(done.details.ok, true);
  assert.equal(events.posts, 1);
  assert.equal(events.confirms, before);
  assert.deepEqual(readFileSync(join(root, done.details.path)), png);
  const duplicate = await call({ prompt: "a lantern courier" });
  assert.equal(duplicate.details.ok, false);
  assert.equal(events.posts, 1);
});

test("declined credit confirmation, invalid names and wrong session bindings produce no Tripo request", async (t) => {
  const { call, ctx, root, events } = fixture(t, false);
  const result = await call({ prompt: "a lantern courier" });
  assert.match(result.content[0].text, /not confirmed/);
  await assert.rejects(call({ name: "../outside", prompt: "draw" }), /INVALID_NAME/);
  const other = join("your_mods", "other");
  mkdirSync(join(root, other));
  await assert.rejects(call({ modDir: other, prompt: "draw" }), /WRONG_MOD/);
  ctx.sessionManager.getEntries = () => [{ type: "custom", customType: "game-helper" }];
  await assert.rejects(call({ prompt: "draw" }), /HELPER_READ_ONLY/);
  assert.equal(events.posts, 0);
  assert.equal(events.downloads, 0);
});

test("cancelling after submission retains a task ID and retrieval incurs no second charge", async (t) => {
  const { call, events } = fixture(t);
  const controller = new AbortController();
  events.onStatus = () => controller.abort();
  const result = await call({ prompt: "a lantern courier" }, controller.signal);
  assert.equal(result.details.ok, false);
  assert.match(result.content[0].text, /taskId=fixture-123/);
  delete events.onStatus;
  const resumed = await call({ taskId: "fixture-123" });
  assert.equal(resumed.details.ok, true);
  assert.equal(events.posts, 1);
  assert.equal(events.confirms, 1);
});
