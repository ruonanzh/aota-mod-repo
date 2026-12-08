import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import register from "../.pi/extensions/generate-concept-art.ts";

const png = readFileSync(resolve(import.meta.dirname, "../reference/lantern-courier/portrait.png"));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "aota-concept-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const modDir = join("your_mods", "sample");
  mkdirSync(join(root, modDir), { recursive: true });
  let def;
  register({ registerTool: (tool) => { def = tool; }, getSettings: () => ({ tripo: { region: "cn", confirmBeforeUse: true } }) });
  const events = { status: 0, downloads: 0, breakImage: false };
  const ctx = {
    cwd: root, hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: join(root, modDir) } }] },
    modelRegistry: { getApiKeyForProvider: async (provider) => { assert.equal(provider, "tripo-cn"); return "test-fixture"; } },
    ui: { confirm: async () => assert.fail("Legacy retrieval must never ask for payment.") },
  };
  const apiResult = (data) => Response.json({ code: 0, data });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.notEqual(init.method, "POST");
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

test("the legacy Tripo entry downloads an existing task and preserves its receipt across failure", async t => {
  const { call, root, events } = fixture(t);
  events.breakImage = true;
  const args = { taskId: "fixture-123" };
  const interrupted = await call(args);
  assert.equal(interrupted.details.ok, false);
  assert.match(interrupted.content[0].text, /fixture-123/);
  assert.equal(readFileSync(join(root, "your_mods/sample/.preview/concept-design/task.txt"), "utf8").trim(), "fixture-123");
  events.breakImage = false;
  const done = await call(args);
  assert.equal(done.details.ok, true);
  assert.deepEqual(readFileSync(join(root, done.details.path)), png);
  assert.equal((await call(args)).details.ok, false);
  assert.equal(events.status, 2);
  assert.equal(events.downloads, 2);
});

test("new concepts, invalid names and wrong session bindings produce no Tripo request", async t => {
  const { call, ctx, root, events } = fixture(t);
  const args = { taskId: "fixture-123" };
  await assert.rejects(call({ prompt: "a lantern courier" }), /generate_2d_asset with type=concept/);
  await assert.rejects(call({ ...args, name: "../outside" }), /INVALID_NAME/);
  const other = join("your_mods", "other");
  mkdirSync(join(root, other));
  await assert.rejects(call({ ...args, modDir: other }), /WRONG_MOD/);
  ctx.sessionManager.getEntries = () => [{ type: "custom", customType: "game-helper" }];
  await assert.rejects(call(args), /HELPER_READ_ONLY/);
  assert.equal(events.status, 0);
  assert.equal(events.downloads, 0);
});

test("cancelling a Tripo download retains the existing task ID for retrieval", async t => {
  const { call, events } = fixture(t);
  const args = { taskId: "fixture-123" };
  const controller = new AbortController();
  events.onStatus = () => controller.abort();
  const result = await call(args, controller.signal);
  assert.equal(result.details.ok, false);
  assert.match(result.content[0].text, /taskId=fixture-123/);
  delete events.onStatus;
  assert.equal((await call(args)).details.ok, true);
  assert.equal(events.downloads, 1);
});
