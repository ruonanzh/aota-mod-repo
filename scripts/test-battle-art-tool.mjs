import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { decodePng, encodePng, readPngSize } from "../.pi/lib/art-png.ts";
import { loadBattleCatalog, loadBattlePage } from "../.pi/lib/battle-art.ts";

const modDir = "your_mods/sample";
const palette = ["#102030", "#d0e0f0"];
const repository = fileURLToPath(new URL("../", import.meta.url));

async function fixture(t) {
  const { runBattleArtTool } = await import("../.pi/lib/battle-art-tool.ts");
  const root = mkdtempSync(join(tmpdir(), "aota-battle-tool-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, modDir), { recursive: true });
  const events = { posts: [], gets: 0, downloads: 0, confirms: 0 };
  const settings = { meshy: { region: "cn", confirmBeforeUse: true } };
  const pi = { getSettings: () => settings };
  const ctx = {
    cwd: root, hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: join(root, modDir) } }] },
    modelRegistry: { getApiKeyForProvider: async () => "msy_fixture" },
    ui: { confirm: async () => { events.confirms++; await events.onConfirm?.(); return !events.decline; } },
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === "https://api.meshy.cn/openapi/v2/image-to-image") {
      assert.equal(init.method, "POST");
      events.posts.push(JSON.parse(init.body));
      if (events.unknown) throw new Error("fixture lost the submission response");
      return Response.json({ id: "fixture-321", status: "PENDING" }, { status: 202, headers: { "Retry-After": "0" } });
    }
    if (url === "https://api.meshy.cn/openapi/v2/tasks/fixture-321") {
      events.gets++;
      events.onStatus?.();
      init.signal?.throwIfAborted();
      return Response.json({ id: "fixture-321", status: "SUCCEEDED", output: { image_urls: ["https://cdn.example.test/page.png"] } });
    }
    if (url === "https://cdn.example.test/page.png") {
      assert.equal(new Headers(init.headers).get("Authorization"), null);
      events.downloads++;
      return new Response(events.raw);
    }
    throw new Error(`Unexpected URL ${url}`);
  });
  return {
    root, ctx, events, settings,
    call: (args, signal) => runBattleArtTool(pi, ctx, { modDir, type: "battle", ...args }, signal, { title: "Fixture", message: "Fixture" }),
  };
}

function makeRaw(catalog, template, page) {
  const [width, height] = catalog.layout.sheet;
  const rgba = Buffer.alloc(width * height * 4, Buffer.from([255, 0, 255, 255]));
  for (const slot of catalog.templates[template].slots.filter(slot => slot.page === page)) {
    const [x, y] = slot.reference_crop;
    for (let row = y + 12; row < y + 48; row++) {
      for (let column = x + 12; column < x + 48; column++) {
        const offset = (row * width + column) * 4;
        rgba.set(column < x + 30 ? [16, 32, 48, 255] : [208, 224, 240, 255], offset);
      }
    }
  }
  return encodePng({ width, height, rgba });
}

test("fixed references list action names, slot indices and the zero-based original page", async (t) => {
  const { call, ctx } = await fixture(t);
  ctx.modelRegistry.getApiKeyForProvider = () => assert.fail("Listing references must not read the Meshy credential");
  const all = await call({ action: "refs" });
  assert.equal(all.templates.length, 12);
  assert(Object.values(all.defaultByMotion).includes("gladiator"));
  assert.equal(all.templates.find(template => template.id === "gladiator").releaseRegisterFrame, 1);
  const selected = await call({ action: "refs", template: "gladiator", page: 0, palette, clips: ["release_forward"] });
  assert.equal(selected.page, 0);
  assert.deepEqual(selected.requiredPages, [0]);
  assert.equal(selected.clipDetails.release_forward.frames.length, 5);
  assert.match(selected.reference, /gladiator\/page-01\.png$/);
  assert.equal(selected.suggestedChromaKey, "#ff00ff");
  await assert.rejects(call({ action: "refs", template: "gladiator", page: -1 }), /INVALID_BATTLE_PAGE/);
});

test("a battle reference directory cannot redirect the uploaded template through a symbolic link", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "aota-battle-ref-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const templateDir = "reference/animation-templates";
  mkdirSync(join(root, templateDir), { recursive: true });
  copyFileSync(join(repository, templateDir, "catalog.json"), join(root, templateDir, "catalog.json"));
  symlinkSync(join(repository, templateDir, "gladiator"), join(root, templateDir, "gladiator"), "junction");
  await assert.rejects(loadBattlePage(root, "gladiator", 0), /INVALID_PATH/);
});

test("paid generation sends the template before the player reference and resumes by receipt without another POST", async (t) => {
  const { call, root, events, settings } = await fixture(t);
  const { reference } = await call({ action: "refs", template: "gladiator", page: 0 });
  const catalog = await loadBattleCatalog(repository);
  events.raw = makeRaw(catalog, "gladiator", 0);
  const playerRef = `${modDir}/identity.webp`;
  const identityBytes = readFileSync(new URL("./fixtures/player-ref/reference.webp", import.meta.url));
  writeFileSync(join(root, playerRef), identityBytes);
  const cancel = new AbortController();
  events.onStatus = () => cancel.abort();
  const requestPrompt = [
    "Draw the Silhouette Tailor with a midnight coat and silver shears. Use image 2 for the character identity.",
    "Match all six poses, their size and foot placement.",
    "Use flat clusters of these colors: #102030, #D0E0F0. Use #FF00FF for the background.",
  ].join("\n\n");
  const params = { action: "generate", name: "tailor", template: "gladiator", page: 0, playerRef, palette, prompt: requestPrompt };
  const confirmed = Promise.withResolvers();
  const released = Promise.withResolvers();
  events.onConfirm = () => { confirmed.resolve(); return released.promise; };
  const pending = call(params, cancel.signal);
  await confirmed.promise;
  const repeated = await call(params).finally(() => released.resolve());
  const interrupted = await pending;
  assert.equal(events.posts.length, 1);
  assert.equal(events.confirms, 1);
  assert.equal(repeated.code, "OUTPUT_BUSY");
  assert.equal(interrupted.code, "CANCELLED");
  assert.equal(interrupted.taskId, "fixture-321");
  const [{ reference_image_urls: refs, prompt, aspect_ratio, background }] = events.posts;
  const [first, second] = refs.map(uri => Buffer.from(uri.split(",")[1], "base64"));
  assert.equal(refs.length, 2);
  assert.deepEqual(first, readFileSync(new URL(`../${reference}`, import.meta.url)));
  assert.deepEqual(second, identityBytes);
  assert.match(refs[1], /^data:image\/webp;base64,/);
  assert.equal(aspect_ratio, "3:2");
  assert.equal(background, "opaque");
  assert.equal(prompt, requestPrompt);
  assert.equal(readFileSync(join(root, modDir, ".preview/battle-art-tailor/task-id.txt"), "utf8").trim(), "fixture-321");
  delete events.onStatus;
  const resume = { action: "generate", name: "tailor", taskId: "fixture-321" };
  settings.meshy.region = "global";
  assert.equal((await call(resume)).code, "TASK_REGION_MISMATCH");
  settings.meshy.region = "cn";
  const done = await call(resume);
  assert.equal(done.ok, true);
  assert.deepEqual(readFileSync(join(root, done.raw)), events.raw);
  assert(done.artifacts.some(path => path.endsWith("/identity.webp")));
  assert.deepEqual(readPngSize(readFileSync(join(root, done.path))), { width: 240, height: 112 });
  assert.equal((await call(resume)).ok, true);
  assert.equal((await call(params)).code, "EXISTING_TASK");
  const reprocessed = await call({ action: "process", name: "offline", source: done.raw });
  assert.equal(reprocessed.ok, true);
  assert.deepEqual(readFileSync(join(root, reprocessed.path)), readFileSync(join(root, done.path)));
  assert.equal(events.downloads, 1);
  assert.equal(events.posts.length, 1);
});

test("offline assembly rejects incomplete, duplicated or cross-template pages and checks its files", async (t) => {
  const { call, root, events } = await fixture(t);
  const catalog = await loadBattleCatalog(repository);
  const process = async (template, page, selectedPalette = palette, name = `${template}-${page}`) => {
    const source = `${modDir}/${template}-${page}.png`;
    writeFileSync(join(root, source), makeRaw(catalog, template, page));
    const result = await call({ action: "process", template, page, source, palette: selectedPalette, name });
    assert.equal(result.ok, true);
    assert.equal((await call({ action: "check", source: result.path })).ok, true);
    return result;
  };
  const { path: first, metadata: firstMetadata } = await process("hunter", 0);
  const { path: second } = await process("hunter", 1, [...palette].reverse());
  const { path: third } = await process("hunter", 2);
  const { path: foreign } = await process("gladiator", 0);
  const { path: differentPalette } = await process("hunter", 2, ["#102030", "#ffffff"], "other-palette");
  const assembly = { action: "assemble", template: "hunter", name: "archer", clips: ["release_forward"] };
  assert.deepEqual((await call({ ...assembly, sources: [first, second] })).missingPages, [2]);
  assert.equal((await call({ ...assembly, sources: [first, first, second, third] })).code, "DUPLICATE_PAGE");
  assert.equal((await call({ ...assembly, sources: [foreign, second, third] })).code, "PAGE_TEMPLATE_MISMATCH");
  assert.equal((await call({ ...assembly, sources: [first, second, differentPalette] })).code, "PAGE_PALETTE_MISMATCH");
  const metadataPath = join(root, firstMetadata);
  const metadataBytes = readFileSync(metadataPath);
  writeFileSync(metadataPath, JSON.stringify({ ...JSON.parse(metadataBytes), build: "0" }));
  assert.equal((await call({ ...assembly, sources: [first, second, third] })).code, "TEMPLATE_VERSION_MISMATCH");
  writeFileSync(metadataPath, metadataBytes);
  const pagePath = join(root, first);
  const pageBytes = readFileSync(pagePath);
  const page = decodePng(pageBytes);
  for (let offset = 0; offset < page.rgba.length; offset += 4) {
    if (page.rgba[offset + 3] && page.rgba[offset] === 16) {
      page.rgba.set([208, 224, 240], offset);
      break;
    }
  }
  writeFileSync(pagePath, encodePng(page));
  const tampered = await call({ action: "check", source: first });
  assert.deepEqual(tampered.check.errors, ["Processed PNG differs from its saved result."]);
  assert.equal((await call({ ...assembly, sources: [first, second, third] })).code, "PAGE_CHECK_FAILED");
  writeFileSync(pagePath, pageBytes);
  assert.equal(existsSync(join(root, modDir, ".preview/battle-art-archer")), false);
  const done = await call({ ...assembly, sources: [third, first, second] });
  assert.equal(done.ok, true);
  for (const path of [done.path, done.preview, done.metadata, done.manifest, done.loader]) {
    assert(done.artifacts.includes(path));
    assert(existsSync(join(root, path)));
  }
  assert.equal((await call({ action: "check", source: done.path })).ok, true);
  assert.equal((await call({ action: "check", source: done.metadata })).ok, true);
  assert.equal((await call({ action: "check", source: done.manifest })).ok, true);
  writeFileSync(join(root, done.loader), "changed loader\n");
  assert.equal((await call({ action: "check", source: done.path })).ok, false);
  assert.equal((await call({ ...assembly, sources: [first, second, third] })).code, "OUTPUT_EXISTS");
  assert.equal(events.posts.length, 0);
});

test("bound paths, helper access, declined credits and unknown submission protect battle jobs", async (t) => {
  const { call, ctx, root, events } = await fixture(t);
  const params = { action: "generate", name: "guard", template: "gladiator", page: 0, palette, prompt: "Draw an armored tailor." };
  const outside = join(root, "outside");
  mkdirSync(outside);
  mkdirSync(join(root, "your_mods/other"));
  await assert.rejects(call({ ...params, modDir: "your_mods/other" }), /WRONG_MOD/);
  await assert.rejects(call({ ...params, playerRef: `${modDir}/../../outside/key.png` }), /INVALID_PATH/);
  symlinkSync(outside, join(root, modDir, ".preview"), "junction");
  await assert.rejects(call(params), /INVALID_PATH/);
  rmSync(join(root, modDir, ".preview"));
  const oldEntries = ctx.sessionManager.getEntries;
  ctx.sessionManager.getEntries = () => [...oldEntries(), { type: "custom", customType: "game-helper" }];
  await assert.rejects(call(params), /HELPER_READ_ONLY/);
  ctx.sessionManager.getEntries = oldEntries;
  events.decline = true;
  const declined = await call(params);
  assert.equal(declined.code, "CREDIT_DECLINED");
  assert.equal(existsSync(join(root, modDir, ".preview/battle-art-guard")), false);
  assert.equal(events.posts.length, 0);
  events.decline = false;
  events.unknown = true;
  assert.equal((await call(params)).code, "NETWORK");
  assert.equal((await call(params)).code, "OUTPUT_EXISTS");
  assert.equal(events.posts.length, 1);
});
