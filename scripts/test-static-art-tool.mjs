import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runStaticArtTool } from "../.pi/lib/static-art-tool.ts";
import { encodePng, readPngSize } from "../.pi/lib/art-png.ts";

const modDir = "your_mods/sample";
const face = encodePng({ width: 48, height: 48, rgba: Buffer.alloc(48 * 48 * 4, 255) });
const opaqueSquare = encodePng({ width: 1024, height: 1024, rgba: Buffer.alloc(1024 * 1024 * 4, 255) });

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "aota-static-tool-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, modDir), { recursive: true });
  const events = { posts: [], gets: 0, downloads: 0, confirms: 0 };
  const settings = { meshy: { region: "cn", confirmBeforeUse: true } };
  const pi = { getSettings: () => settings };
  const ctx = {
    cwd: root, hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: join(root, modDir) } }] },
    modelRegistry: { getApiKeyForProvider: async (provider) => { assert.equal(provider, `meshy-${settings.meshy.region}`); return "msy_fixture"; } },
    ui: { confirm: async () => { events.confirms++; events.onConfirm?.(); return !events.decline; } },
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === "https://api.meshy.cn/openapi/v2/text-to-image" || url === "https://api.meshy.cn/openapi/v2/image-to-image") {
      assert.equal(init.method, "POST");
      events.posts.push({ url, body: JSON.parse(init.body) });
      if (events.unknown) throw new Error("fixture lost the response after a potential submission");
      return Response.json({ id: "fixture-123", status: "PENDING" }, { status: 202, headers: { "Retry-After": "0" } });
    }
    if (url === "https://api.meshy.cn/openapi/v2/tasks/fixture-123") {
      events.gets++;
      events.onStatus?.();
      if (init.signal?.aborted) throw init.signal.reason;
      return Response.json({ id: "fixture-123", status: "SUCCEEDED", output: { image_urls: ["https://cdn.example.test/asset.png"] } });
    }
    if (url === "https://cdn.example.test/asset.png") {
      assert.equal(new Headers(init.headers).get("Authorization"), null);
      events.downloads++;
      return new Response(events.raw ?? face);
    }
    throw new Error(`Unexpected URL ${url}`);
  });
  return {
    root, ctx, events, settings,
    call: (args, signal) => runStaticArtTool(pi, ctx, { modDir, type: "champion_face", ...args }, signal, { title: "Fixture", message: "Fixture" }),
  };
}

test("a cancelled paid task keeps its ID, cannot submit twice, and resumes with saved options", async (t) => {
  const { call, root, events, settings } = fixture(t);
  const abort = new AbortController();
  events.onStatus = () => abort.abort();
  const params = { action: "generate", name: "mask", prompt: "An ivory mask facing right" };
  const concurrent = await Promise.all([call(params, abort.signal), call(params)]);
  assert.equal(events.posts.length, 1);
  assert.equal(events.confirms, 1);
  assert(concurrent.every((result) => !result.ok));
  assert(concurrent.some((result) => result.taskId === "fixture-123"));
  assert.equal(readFileSync(join(root, modDir, ".preview/static-art-mask/task-id.txt"), "utf8").trim(), "fixture-123");
  assert.equal(events.posts[0].url, "https://api.meshy.cn/openapi/v2/text-to-image");
  assert.equal(events.posts[0].body.prompt, params.prompt);
  assert.equal(events.posts[0].body.reference_image_urls, undefined);
  delete events.onStatus;
  settings.meshy.region = "global";
  const wrongRegion = await call({ action: "generate", name: "mask", taskId: "fixture-123" });
  assert.equal(wrongRegion.code, "TASK_REGION_MISMATCH");
  assert.equal(events.gets, 1);
  settings.meshy.region = "cn";
  const recovered = await call({ action: "generate", name: "mask", taskId: "fixture-123" });
  assert.equal(recovered.ok, true);
  assert.equal(events.posts.length, 1);
  assert.deepEqual(readFileSync(join(root, recovered.raw)), face);
  assert.deepEqual(readPngSize(readFileSync(join(root, recovered.path))), { width: 48, height: 48 });
  assert.deepEqual(readPngSize(readFileSync(join(root, recovered.preview))), { width: 384, height: 384 });
  assert.equal((await call(params)).ok, false);
  const downloaded = events.downloads;
  const reread = await call({ action: "generate", name: "mask", taskId: "fixture-123" });
  assert.equal(reread.ok, true);
  assert.equal(events.downloads, downloaded);
  assert.equal(events.posts.length, 1);
});

test("a finished download survives invalid crop mapping and lets an agent fix it offline", async (t) => {
  const { call, root, events } = fixture(t);
  const refs = await call({ action: "refs", type: "upgrade" });
  const reference = refs.references.find((item) => item.path.endsWith("/chivalry.png"));
  assert(reference);
  const options = { type: "upgrade", palette: ["#ffffff"] };
  const rejected = await call({ ...options, action: "generate", name: "crop", reference: reference.path, prompt: "An upgrade icon" });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, "PROCESS_FAILED");
  assert.match(rejected.reason, /raw 48x48 PNG/);
  assert.equal(rejected.taskId, "fixture-123");
  assert.deepEqual(readFileSync(join(root, rejected.raw)), face);
  const recropped = await call({ ...options, action: "process", name: "cropped", source: rejected.raw, crop: [0, 0, 48, 48] });
  assert.equal(recropped.ok, true);
  assert.deepEqual(readPngSize(readFileSync(join(root, recropped.path))), { width: 24, height: 24 });
  assert.equal(events.posts.length, 1);
  assert.equal(events.downloads, 1);
});

test("generate requests an opaque canvas for an explicit key and rejects palette conflicts before payment", async (t) => {
  const { call, events } = fixture(t);
  const prompt = "An ivory face on a solid #FF00FF background";
  const chromaKey = "#FF00FF";
  await assert.rejects(call({ action: "generate", name: "conflict", prompt, chromaKey, palette: ["#fe04f6"] }), /background key/i);
  assert.equal(events.posts.length, 0);
  assert.equal(events.confirms, 0);
  assert.equal((await call({ action: "generate", name: "keyed", prompt, chromaKey })).ok, true);
  assert.equal(events.posts[0].body.background, "opaque");
  assert.equal(events.posts[0].body.prompt, prompt);
});

test("uncertain submission reserves the name and accepts a recovered task ID", async (t) => {
  const { call, events } = fixture(t);
  events.unknown = true;
  const params = { action: "generate", name: "uncertain", prompt: "a portrait" };
  assert.equal((await call(params)).ok, false);
  assert.equal((await call(params)).ok, false);
  assert.equal(events.posts.length, 1);
  assert.equal((await call({ action: "generate", name: "uncertain", taskId: "fixture-123" })).ok, true);
  assert.equal(events.posts.length, 1);
});

test("same-slot reference and independent palette enter Meshy in order, then permit offline recoloring", async (t) => {
  const { call, root, events, settings } = fixture(t);
  const refs = await call({ action: "refs", type: "upgrade" });
  const reference = refs.references.find((item) => item.path.endsWith("/chivalry.png"));
  assert(reference);
  assert.deepEqual(reference.size, [24, 24]);
  writeFileSync(join(root, modDir, "palette.txt"), "#000000\n#FFFFFF\n");
  writeFileSync(join(root, modDir, "identity.png"), face);
  events.onConfirm = () => writeFileSync(join(root, modDir, "palette.txt"), "#123456\n");
  events.raw = opaqueSquare;
  const prompt = "Match grain in image 1 and colors in image 2. Show the character in image 3.";
  const done = await call({ action: "generate", name: "chivalry", type: "upgrade", reference: reference.id, palette: `${modDir}/palette.txt`, playerRef: `${modDir}/identity.png`, prompt });
  assert.equal(done.ok, true);
  const [post] = events.posts;
  assert.equal(post.url, "https://api.meshy.cn/openapi/v2/image-to-image");
  assert.equal(post.body.prompt, prompt);
  assert.equal(post.body.background, "opaque");
  const referenceBytes = post.body.reference_image_urls.map((uri) => Buffer.from(uri.split(",")[1], "base64"));
  assert.equal(referenceBytes.length, 3);
  assert.deepEqual(readPngSize(referenceBytes[0]), { width: 1024, height: 1024 });
  assert(readPngSize(referenceBytes[1]).width >= 32);
  assert.deepEqual(referenceBytes[2], face);
  assert.deepEqual(done.check.colors, ["#ffffff"]);
  assert.equal(done.rawReference.matchesReferenceCanvas, true);
  assert.deepEqual(readPngSize(readFileSync(join(root, done.path))), { width: 24, height: 24 });
  assert.deepEqual(readPngSize(readFileSync(join(root, done.comparison))), { width: 50, height: 24 });
  settings.meshy.region = "global";
  const edited = await call({ action: "process", name: "edit", type: "upgrade", source: done.raw, palette: ["#123456"] });
  assert.equal(edited.ok, true);
  assert.notDeepEqual(readFileSync(join(root, edited.path)), readFileSync(join(root, done.path)));
  const checked = await call({ action: "check", type: "upgrade", source: edited.path, palette: ["#123456"] });
  assert.equal(checked.ok, true);
  assert.equal((await call({ action: "process", name: "edit", type: "upgrade", source: done.raw, palette: ["#FFFFFF"] })).ok, false);
  assert.equal(events.posts.length, 1);
  assert.equal(events.downloads, 1);
});

test("helper, wrong bindings, traversal, symbolic links and declined credits protect the workspace", async (t) => {
  const { call, ctx, root, events } = fixture(t);
  const params = { action: "generate", name: "preview", prompt: "a portrait" };
  const outside = join(root, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "source.png"), face);
  mkdirSync(join(root, "your_mods/other"));
  await assert.rejects(call({ ...params, modDir: "your_mods/other" }), /WRONG_MOD/);
  await assert.rejects(call({ ...params, name: "../escape" }), /INVALID_NAME/);
  await assert.rejects(call({ ...params, playerRef: `${modDir}/../../outside/source.png` }), /INVALID_PATH/);
  await assert.rejects(call({ ...params, playerRef: join(outside, "source.png") }), /INVALID_PATH/);
  symlinkSync(outside, join(root, modDir, ".preview"), "junction");
  await assert.rejects(call(params), /INVALID_PATH/);
  await assert.rejects(call({ action: "check", source: `${modDir}/.preview/source.png` }), /INVALID_PATH/);
  rmSync(join(root, modDir, ".preview"));
  const getEntries = ctx.sessionManager.getEntries;
  ctx.sessionManager.getEntries = () => [...getEntries(), { type: "custom", customType: "game-helper" }];
  await assert.rejects(call(params), /HELPER_READ_ONLY/);
  ctx.sessionManager.getEntries = getEntries;
  events.decline = true;
  assert.equal((await call(params)).ok, false);
  assert.equal(existsSync(join(root, modDir, ".preview/static-art-preview")), false);
  assert.deepEqual(readdirSync(outside), ["source.png"]);
  assert.equal(events.posts.length, 0);
});

test("replacing the preview ancestor with a link during confirmation cannot redirect writes", async (t) => {
  const { call, root, events } = fixture(t);
  const outside = join(root, "outside");
  const preview = join(root, modDir, ".preview");
  mkdirSync(outside);
  events.onConfirm = () => {
    renameSync(preview, `${preview}-saved`);
    symlinkSync(outside, preview, "junction");
  };
  const done = await call({ action: "generate", name: "preview", prompt: "a portrait" });
  assert.equal(done.ok, false);
  assert.equal(done.code, "INVALID_PATH");
  assert.equal(events.posts.length, 0);
  assert.deepEqual(readdirSync(outside), []);
});
