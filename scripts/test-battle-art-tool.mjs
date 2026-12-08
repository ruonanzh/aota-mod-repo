import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { decodePng, encodePng, readPngSize } from "../.pi/lib/art-png.ts";
import { loadBattleCatalog, loadBattlePage } from "../.pi/lib/battle-art.ts";
import { blitNearest, newImage } from "../.pi/lib/static-art.ts";
import { arkPlanImageEndpoint, arkPngResponse, useArkImageCredential } from "./fixtures/ark-image.mjs";

const modDir = "your_mods/sample";
const palette = ["#102030", "#d0e0f0"];
const repository = fileURLToPath(new URL("../", import.meta.url));

async function fixture(t) {
  const { runBattleArtTool } = await import("../.pi/lib/battle-art-tool.ts");
  const root = mkdtempSync(join(tmpdir(), "aota-battle-tool-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, modDir), { recursive: true });
  useArkImageCredential(t, root);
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
    if (url === arkPlanImageEndpoint) {
      assert.equal(init.method, "POST");
      events.posts.push(JSON.parse(init.body));
      if (events.unknown) throw new Error("fixture lost the submission response");
      events.onPost?.();
      init.signal?.throwIfAborted();
      return arkPngResponse(events.raw);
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
  assert.equal(all.templates.filter(template => !template.id.endsWith("_4x4")).length, 12);
  assert.equal(all.defaultByMotion.melee, "gladiator_4x4");
  assert.equal(all.templates.find(template => template.id === "gladiator").releaseRegisterFrame, 1);
  const selected = await call({ action: "refs", template: "gladiator", page: 0, palette, clips: ["release_forward"] });
  assert.equal(selected.page, 0);
  assert.deepEqual(selected.requiredPages, [0]);
  assert.equal(selected.clipDetails.release_forward.frames.length, 5);
  assert.match(selected.reference, /gladiator\/page-01\.png$/);
  assert.equal(selected.suggestedChromaKey, "#ff00ff");
  await assert.rejects(call({ action: "refs", template: "gladiator", page: -1 }), /INVALID_BATTLE_PAGE/);
});

test("two-sheet battle refs describe four enlarged defaults and require the approved concept before submission", async t => {
  const { call, events } = await fixture(t);
  const all = await call({ action: "refs" });
  assert.equal(all.defaultByMotion.melee, "gladiator_4x4");
  for (const id of ["gladiator_4x4", "hunter_4x4", "sorcerer_4x4", "bastion_4x4"]) {
    const entry = all.templates.find(template => template.id === id);
    assert.equal(entry.pageCount, 2);
    assert.equal(entry.clips.length, 7);
    assert(entry.role && entry.attackStyle && entry.motion.length);
  }
  assert(all.templates.some(template => template.id === "gladiator"));
  const selected = await call({ action: "refs", template: "gladiator_4x4", page: 0 });
  assert.deepEqual(readPngSize(readFileSync(join(repository, selected.reference))), { width: 1536, height: 1024 });
  await assert.rejects(call({
    action: "generate", name: "no-concept", template: "gladiator_4x4", page: 0, palette, prompt: "Draw a short melee strike.",
  }), /BATTLE_CONCEPT_REQUIRED/);
  assert.deepEqual(events, { posts: [], gets: 0, downloads: 0, confirms: 0 });
});

test("two-sheet battle generation sends the marked page, color swatch and approved concept, then assembles a design card", async t => {
  const { call, root, events } = await fixture(t);
  const template = "gladiator_4x4";
  const playerRef = `${modDir}/identity.webp`;
  const identity = readFileSync(new URL("./fixtures/player-ref/reference.webp", import.meta.url));
  writeFileSync(join(root, playerRef), identity);
  const catalog = await loadBattleCatalog(repository, "4x4");
  const releaseRefs = await call({ action: "refs", template, page: 0 });
  const defaultReference = readFileSync(join(repository, releaseRefs.reference));
  assert.equal(releaseRefs.releaseRegisterFrame, 1);
  events.raw = makeRaw(catalog, template, 0);
  const release = await call({
    action: "generate", name: "release", template, page: 0, playerRef, palette, releaseRegisterFrame: 3,
    prompt: "Draw a short melee strike. Show the release at frame 4.",
  });
  assert.equal(release.ok, true, JSON.stringify(release));
  assert.equal(release.releaseRegisterFrame, 3);
  const candidates = events.posts[0].image.map(uri => Buffer.from(uri.split(",")[1], "base64"));
  assert.equal(candidates.length, 3);
  assert.deepEqual(readPngSize(candidates[0]), { width: 1536, height: 1024 });
  assert.notDeepEqual(candidates[0], defaultReference);
  const previousMark = decodePng(defaultReference), movedMark = decodePng(candidates[0]);
  const sampleMark = (png, cell) => png.rgba.readUInt32BE(4 * ((204 + 20) * png.width + 384 * cell + 328 + 18));
  assert.notEqual(sampleMark(previousMark, 1), 0xffffffff);
  assert.equal(sampleMark(movedMark, 1), 0xffffffff);
  assert.equal(sampleMark(movedMark, 3), sampleMark(previousMark, 1));
  assert.deepEqual(candidates[0], readFileSync(join(root, modDir, ".preview/battle-art-release/template.png")));
  assert.deepEqual(candidates[2], identity);
  const colors = new Set();
  const swatch = decodePng(candidates[1]).rgba;
  for (let i = 0; i < swatch.length; i += 4) colors.add(swatch.subarray(i, i + 3).toString("hex"));
  assert.deepEqual([...colors].sort(), ["102030", "d0e0f0"]);
  assert.deepEqual(readPngSize(readFileSync(join(root, release.preview))), { width: 2560, height: 1792 });
  assert.equal(events.posts[0].size, "1536x1024");
  assert.equal(events.posts[0].background, "opaque");

  const supportInput = `${modDir}/support.png`;
  writeFileSync(join(root, supportInput), makeRaw(catalog, template, 1));
  const support = await call({ action: "process", template, page: 1, palette, source: supportInput, name: "support" });
  assert.equal(support.ok, true);
  const args = { action: "assemble", template, name: "tailor", sources: [release.path, support.path] };
  const invalid = await call({ ...args, name: "invalid-cue", releaseRegisterFrame: 5 });
  assert.equal(invalid.code, "INVALID_RELEASE_REGISTER_FRAME");
  const assembled = await call(args);
  assert.equal(assembled.ok, true, JSON.stringify(assembled));
  const manifest = JSON.parse(readFileSync(join(root, assembled.manifest), "utf8"));
  assert.equal(manifest.release_register_frame, 3);
  assert.equal(Object.keys(manifest.clips).length, 7);
  assert.match(readFileSync(join(root, assembled.loader), "utf8"), /sprite\.set\("release_register_frame"/);
  assert.match(assembled.preview, /preview\.png$/, "Pi chat must recognize the animated PNG as an image");
  assert.match(assembled.designCard, /design-card\.modpage\.html$/);
  const card = readFileSync(join(root, assembled.designCard), "utf8");
  assert.match(card, /data:image\/webp;base64,/);
  assert.match(card, /release_forward/);
  assert((card.match(/data:image\/png;base64,/g) ?? []).length >= 7);
  assert.equal((await call({ action: "check", source: assembled.path })).ok, true);
  assert.equal(events.posts.length, 1);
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

test("Ark generation reserves the name and maps the enlarged legacy template. Legacy Meshy retrieval still works.", async (t) => {
  const { call, root, events, settings } = await fixture(t);
  const { reference } = await call({ action: "refs", template: "gladiator", page: 0 });
  const catalog = await loadBattleCatalog(repository);
  const legacyRaw = makeRaw(catalog, "gladiator", 0);
  const large = newImage(1536, 1024);
  blitNearest(large, decodePng(legacyRaw), 0, 0, 2);
  events.raw = encodePng(large);
  const playerRef = `${modDir}/identity.webp`;
  const identityBytes = readFileSync(new URL("./fixtures/player-ref/reference.webp", import.meta.url));
  writeFileSync(join(root, playerRef), identityBytes);
  const cancel = new AbortController();
  events.onPost = () => cancel.abort();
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
  assert.equal(interrupted.taskId, undefined);
  const [{ image: refs, prompt, size, background }] = events.posts;
  const [first, second] = refs.map(uri => Buffer.from(uri.split(",")[1], "base64"));
  assert.equal(refs.length, 2);
  assert.deepEqual(first, readFileSync(new URL(`../${reference}`, import.meta.url)));
  assert.deepEqual(second, identityBytes);
  assert.match(refs[1], /^data:image\/webp;base64,/);
  assert.equal(size, "1536x1024");
  assert.equal(background, "opaque");
  assert.equal(prompt, requestPrompt);
  const submitted = join(root, modDir, ".preview/battle-art-tailor", "request.json");
  const { recipe } = JSON.parse(readFileSync(submitted));
  assert.equal((await call(params)).code, "OUTPUT_EXISTS");
  delete events.onPost;
  const ark = await call({ ...params, name: "ark-retry" });
  assert.equal(ark.ok, true, JSON.stringify(ark));
  assert.deepEqual(readFileSync(join(root, ark.raw)), events.raw);
  assert(ark.artifacts.some(path => path.endsWith("/identity.webp")));
  assert.deepEqual(readPngSize(readFileSync(join(root, ark.path))), { width: 240, height: 112 });
  const reprocessed = await call({ action: "process", name: "offline", source: ark.raw });
  assert.equal(reprocessed.ok, true);
  assert.deepEqual(readFileSync(join(root, reprocessed.path)), readFileSync(join(root, ark.path)));

  const oldJob = join(root, modDir, ".preview/battle-art-legacy");
  mkdirSync(oldJob);
  writeFileSync(join(oldJob, "task.json"), JSON.stringify(recipe));
  writeFileSync(join(oldJob, "task-id.txt"), "fixture-321\n");
  events.raw = legacyRaw;
  const resume = { action: "generate", name: "legacy", taskId: "fixture-321" };
  settings.meshy.region = "global";
  assert.equal((await call(resume)).code, "TASK_REGION_MISMATCH");
  settings.meshy.region = "cn";
  const legacy = await call(resume);
  assert.equal(legacy.ok, true, JSON.stringify(legacy));
  assert.deepEqual(readFileSync(join(root, legacy.raw)), legacyRaw);
  assert.equal((await call(resume)).ok, true);
  assert.equal(events.posts.length, 2);
  assert.equal(events.downloads, 1);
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
  assert.equal(declined.code, "ARK_GENERATION_NOT_CONFIRMED");
  assert.equal(existsSync(join(root, modDir, ".preview/battle-art-guard")), false);
  assert.equal(events.posts.length, 0);
  events.decline = false;
  events.unknown = true;
  assert.equal((await call(params)).code, "GENERATION_FAILED");
  assert.equal((await call(params)).code, "OUTPUT_EXISTS");
  assert.equal(events.posts.length, 1);
});
