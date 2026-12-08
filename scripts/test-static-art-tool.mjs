import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkStatic, createPaletteSwatch, padComparison, prepareStaticReference } from "../.pi/lib/static-art.ts";
import { runConceptArtTool } from "../.pi/lib/concept-art-tool.ts";
import { runStaticArtTool } from "../.pi/lib/static-art-tool.ts";
import { decodePng, encodePng, readPngSize } from "../.pi/lib/art-png.ts";

import { arkPlanImageEndpoint, arkPngResponse, useArkImageCredential } from "./fixtures/ark-image.mjs";

const modDir = "your_mods/sample";
const face = encodePng({ width: 48, height: 48, rgba: Buffer.alloc(48 * 48 * 4, 255) });
const opaqueSquare = encodePng({ width: 1024, height: 1024, rgba: Buffer.alloc(1024 * 1024 * 4, 255) });

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "aota-static-tool-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, modDir), { recursive: true });
  const events = { posts: [], gets: 0, downloads: 0, confirms: 0 };
  useArkImageCredential(t, root);
  const settings = { meshy: { region: "cn", confirmBeforeUse: true } };
  const pi = { getSettings: () => settings };
  const ctx = {
    cwd: root, hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: join(root, modDir) } }] },
    modelRegistry: { getApiKeyForProvider: async (provider) => { assert.equal(provider, `meshy-${settings.meshy.region}`); return "msy_fixture"; } },
    ui: { confirm: async () => { events.confirms++; events.onConfirm?.(); return !events.decline; } },
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === arkPlanImageEndpoint) {
      assert.equal(init.method, "POST");
      const body = JSON.parse(init.body);
      events.posts.push({ url, body });
      if (events.unknown) throw new Error("fixture lost the response after a potential submission");
      return arkPngResponse(events.raw ?? opaqueSquare);
    }
    if (url === "https://api.meshy.cn/openapi/v2/tasks/fixture-123") {
      events.gets++;
      events.onStatus?.();
      if (init.signal?.aborted) throw init.signal.reason;
      return Response.json({ id: "fixture-123", status: "SUCCEEDED", output: { image_urls: events.outputs ?? ["https://cdn.example.test/asset.png"] } });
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
    concept: (args, signal) => runConceptArtTool(pi, ctx, { modDir, type: "zodiac_concept", ...args }, signal, { title: "Fixture", message: "Fixture" }),
  };
}

test("a cancelled legacy Meshy task retrieves its saved options without submitting to Ark", async t => {
  const { call, root, events, settings } = fixture(t);
  const job = join(root, modDir, ".preview/static-art-mask");
  mkdirSync(job, { recursive: true });
  writeFileSync(join(job, "task.json"), JSON.stringify({
    version: 1, region: "cn", type: "champion_face", prompt: "An ivory mask facing right",
    aspectRatio: "1:1", background: "transparent",
  }));
  writeFileSync(join(job, "task-id.txt"), "fixture-123");
  const retrieve = signal => call({ action: "generate", name: "mask", taskId: "fixture-123" }, signal);
  const abort = new AbortController();
  events.onStatus = () => abort.abort();
  assert.equal((await retrieve(abort.signal)).code, "CANCELLED");
  delete events.onStatus;
  settings.meshy.region = "global";
  assert.equal((await retrieve()).code, "TASK_REGION_MISMATCH");
  assert.equal(events.gets, 1);
  settings.meshy.region = "cn";
  const recovered = await retrieve();
  assert.equal(recovered.ok, true);
  assert.deepEqual(readFileSync(join(root, recovered.raw)), face);
  assert.deepEqual(readPngSize(readFileSync(join(root, recovered.path))), { width: 48, height: 48 });
  assert.deepEqual(readPngSize(readFileSync(join(root, recovered.preview))), { width: 384, height: 384 });
  assert.equal((await call({ action: "generate", name: "mask", prompt: "An ivory mask." })).code, "EXISTING_TASK");
  assert.equal((await retrieve()).ok, true);
  assert.equal(events.downloads, 1);
  assert.equal(events.posts.length, 0);
  assert.equal(events.confirms, 0);
});

test("Zodiac concept sends the enlarged stock portrait and optional original JPEG to Ark", async t => {
  const { concept, events, root } = fixture(t);
  const styleRef = "SUMMON_GREED";
  const original = readFileSync(new URL("../reference/art-samples/zodiac-portrait/summon_greed.png", import.meta.url));
  const expectedStyle = prepareStaticReference(original, [1152, 1536]);
  const playerRef = modDir + "/reference.jpg";
  const jpg = readFileSync(new URL("./fixtures/player-ref/reference.jpg", import.meta.url));
  writeFileSync(join(root, playerRef), jpg);
  const prompt = "A copper snail surrounded by teal spring water and moss leaves.";
  await assert.rejects(concept({ name: "no-style", prompt }), /REFERENCE_REQUIRED/);
  await assert.rejects(concept({ name: "wrong-style", styleRef: "sorcerer", prompt }), /INVALID_REFERENCE/);
  assert.equal(events.posts.length, 0);
  assert.equal(events.confirms, 0);

  events.raw = expectedStyle.png;
  const done = await concept({ name: "spring", styleRef, playerRef, prompt });
  assert.equal(done.ok, true);
  assert.equal(done.type, "zodiac_concept");
  assert.deepEqual(events.posts.map(({ body }) => [body.prompt, body.size, body.background]), [[prompt, "1152x1536", "transparent"]]);
  assert.deepEqual(events.posts[0].body.image, [
    "data:image/png;base64," + expectedStyle.png.toString("base64"),
    "data:image/jpeg;base64," + jpg.toString("base64"),
  ]);
  assert.deepEqual(readFileSync(join(root, done.path)), events.raw);
  assert.equal(events.posts.length, 1);
  assert.equal(events.confirms, 1);
  const noPlayerRef = await concept({ name: "style-only", styleRef, prompt });
  assert.equal(noPlayerRef.ok, true);
  assert.deepEqual(events.posts[1].body.image, [events.posts[0].body.image[0]]);
});

test("an unexpected Ark image size preserves the raw image and lets an agent fix it offline", async (t) => {
  const { call, root, events } = fixture(t);
  const refs = await call({ action: "refs", type: "upgrade" });
  const reference = refs.references.find((item) => item.path.endsWith("/chivalry.png"));
  assert(reference);
  const options = { type: "upgrade", palette: ["#ffffff"] };
  events.raw = face;
  const rejected = await call({ ...options, action: "generate", name: "crop", reference: reference.path, prompt: "An upgrade icon" });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, "ARK_IMAGE_SIZE_MISMATCH");
  assert.equal(rejected.taskId, undefined);
  assert.deepEqual(readFileSync(join(root, rejected.raw)), face);
  const recropped = await call({ ...options, action: "process", name: "cropped", source: rejected.raw, crop: [0, 0, 48, 48] });
  assert.equal(recropped.ok, true);
  assert.deepEqual(readPngSize(readFileSync(join(root, recropped.path))), { width: 24, height: 24 });
  assert.equal(events.posts.length, 1);
  assert.equal(events.downloads, 0);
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

test("uncertain Ark submission reserves the name without permitting another request", async (t) => {
  const { call, events, root } = fixture(t);
  events.unknown = true;
  const params = { action: "generate", name: "uncertain", prompt: "a portrait" };
  assert.equal((await call(params)).ok, false);
  assert.equal((await call(params)).ok, false);
  assert.equal(events.posts.length, 1);
  assert.equal((await call({ action: "generate", name: "uncertain", taskId: "fixture-123" })).code, "MISSING_TASK_RECEIPT");
  assert.equal(JSON.parse(readFileSync(join(root, modDir, ".preview/static-art-uncertain/request.json"))).prompt, params.prompt);
  assert.equal(events.posts.length, 1);
});

test("same-slot reference and independent palette enter Ark in order, then permit offline recoloring", async (t) => {
  const { call, root, events, settings } = fixture(t);
  const refs = await call({ action: "refs", type: "upgrade" });
  const reference = refs.references.find((item) => item.path.endsWith("/chivalry.png"));
  assert(reference);
  assert.deepEqual(reference.size, [24, 24]);
  writeFileSync(join(root, modDir, "palette.txt"), "#000000\n#FFFFFF\n");
  events.onConfirm = () => writeFileSync(join(root, modDir, "palette.txt"), "#123456\n");
  events.raw = opaqueSquare;
  const prompt = "Show an anchor for the requested Upgrade.";
  const done = await call({ action: "generate", name: "chivalry", type: "upgrade", reference: reference.id, palette: `${modDir}/palette.txt`, prompt });
  assert.equal(done.ok, true);
  const [post] = events.posts;
  assert.equal(post.url, arkPlanImageEndpoint);
  assert.equal(post.body.prompt, prompt);
  assert.equal(post.body.background, "opaque");
  const referenceBytes = post.body.image.map((uri) => Buffer.from(uri.split(",")[1], "base64"));
  assert.equal(referenceBytes.length, 2);
  assert.deepEqual(readPngSize(referenceBytes[0]), { width: 1024, height: 1024 });
  assert(readPngSize(referenceBytes[1]).width >= 32);
  assert.equal(done.artifacts.some(path => path.includes("/identity.")), false);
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
  assert.equal(events.downloads, 0);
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

const nativeUnfake = (process.platform === "darwin" && process.arch === "arm64") ||
  (process.platform === "win32" && process.arch === "x64") || Boolean(process.env.UNFAKE_BIN);

function portraitSource(root, colorful = false) {
  const width = 360, height = 440;
  const rgba = Buffer.alloc(width * height * 4, Buffer.from([255, 0, 255, 0]));
  for (let y = 16; y < 94; y++) {
    for (let x = 16; x < 94; x++) {
      const color = colorful ? [(Math.floor(x / 2) * 5) % 250, y, 50] : [45, 67, 89];
      rgba.set([...color, 255], 4 * ((y + 5) * width + x + 6));
    }
  }
  const source = modDir + "/concept.png";
  writeFileSync(join(root, source), encodePng({ width, height, rgba }));
  return source;
}

test("a local concept crop derives a GPL palette from visible pixels and reuses it for both icons", { skip: !nativeUnfake }, async t => {
  const { call, root, events } = fixture(t);
  const source = portraitSource(root, true);
  const portrait = await call({ action: "process", type: "champion_portrait", name: "portrait", source, crop: [6, 5, 344, 424] });
  assert.equal(portrait.ok, true);
  assert.deepEqual(portrait.check.size, [172, 212]);
  assert.deepEqual(portrait.check.bounds, [8, 8, 39, 39]);
  assert.match(portrait.palettePath ?? "", /\/palette\.gpl$/);
  const gpl = readFileSync(join(root, portrait.palettePath), "utf8");
  assert.match(gpl, /^GIMP Palette\r?\n/);
  const colors = gpl.split(/\r?\n/).filter(line => /^\s*\d+\s+\d+\s+\d+/.test(line))
    .map(line => "#" + Buffer.from(line.trim().split(/\s+/).slice(0, 3).map(Number)).toString("hex"));
  assert(colors.length > 1 && colors.length <= 16);
  assert.deepEqual(colors.sort(), [...portrait.check.colors].sort());
  assert(!colors.includes("#ff00ff"));
  const img = decodePng(readFileSync(join(root, portrait.path)));
  assert.equal(img.rgba[3], 0);
  assert.equal(img.rgba[(86 * 172 + 86) * 4 + 3], 0);
  const face = await call({ action: "process", type: "champion_face", name: "face", source: portrait.path, crop: [0, 0, 48, 48], palette: portrait.palettePath });
  assert.equal(face.ok, true);
  assert.deepEqual(face.check.size, [48, 48]);
  const symbol = await call({ action: "process", type: "champion_symbol", name: "symbol", source: face.path, palette: portrait.palettePath });
  assert.equal(symbol.ok, true);
  assert.deepEqual(symbol.check.size, [16, 16]);
  assert(symbol.check.colors.includes("#000000"));
  assert(symbol.check.colors.every(color => color === "#000000" || colors.includes(color)));
  assert.equal(events.posts.length, 0);
  assert.equal(events.confirms, 0);
});

test("a local portrait uses a supplied GPL and rejects fractional crops before writing results", { skip: !nativeUnfake }, async t => {
  const { call, root } = fixture(t);
  const source = portraitSource(root);
  const palette = modDir + "/chosen.gpl";
  writeFileSync(join(root, palette), "GIMP Palette\r\nName: Chosen\r\nColumns: 2\r\n#\r\n 10 20 30 Dark Coat\r\n 80 90 100\tLight Mask\r\n");
  const basic = { action: "process", type: "champion_portrait", source, palette };
  const invalid = await call({ ...basic, name: "fractional", crop: [0, 0, 215, 265] });
  assert.equal(invalid.ok, false);
  assert.match(invalid.reason, /integer multiple/);
  assert(!existsSync(join(root, modDir, ".preview/static-art-fractional")));
  const portrait = await call({ ...basic, name: "fixed", crop: [6, 5, 344, 424] });
  assert.equal(portrait.ok, true);
  assert(portrait.check.colors.every(color => ["#0a141e", "#505a64"].includes(color)));
  const exported = readFileSync(join(root, portrait.palettePath), "utf8");
  assert.match(exported, /\b10\s+20\s+30\b/);
  assert.match(exported, /\b80\s+90\s+100\b/);
});

test("the approved Zodiac crop uses the selected original size and exports its transparent portrait palette", { skip: !nativeUnfake }, async t => {
  const { call, root, events } = fixture(t);
  const source = modDir + "/zodiac-concept.png";
  const width = 205, height = 245;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 11; y < 233; y++) {
    for (let x = 15; x < 191; x++) {
      const color = x < 45 || x >= 161 || y < 25 || y >= 219 ? [255, 0, 255, 255]
        : x < 85 ? [115, 82, 48, 255] : [18, 130, 126, 160];
      rgba.set(color, 4 * (y * width + x));
    }
  }
  writeFileSync(join(root, source), encodePng({ width, height, rgba }));
  const recipe = { action: "process", type: "zodiac_portrait", source, reference: "SUMMON_GREED", chromaKey: "#ff00ff" };
  const mismatched = await call({ ...recipe, name: "wrong-size", size: [100, 128], crop: [15, 11, 176, 222] });
  assert.equal(mismatched.ok, false);
  assert.equal(mismatched.code, "REFERENCE_SIZE_MISMATCH");
  const fractional = await call({ ...recipe, name: "wrong-crop", crop: [0, 0, 176, 221] });
  assert.equal(fractional.ok, false);
  assert.match(fractional.reason, /88:111/);
  const portrait = await call({ ...recipe, name: "spring-portrait", crop: [15, 11, 176, 222] });
  assert.equal(portrait.ok, true, portrait.reason ?? portrait.check?.errors?.join(" "));
  assert.deepEqual(portrait.check.size, [88, 111]);
  assert.deepEqual(portrait.check.bounds, [15, 7, 58, 97]);
  assert.equal(portrait.check.alpha.transparentCorners, 4);
  assert(portrait.check.alpha.partial > 0);
  const palette = readFileSync(join(root, portrait.palettePath), "utf8");
  assert.match(palette, /^GIMP Palette/);
  assert.match(palette, /\b115\s+82\s+48\b/);
  assert.match(palette, /\b18\s+130\s+126\b/);
  assert(!palette.match(/\b255\s+0\s+255\b/));

  const checked = await call({ action: "check", type: recipe.type, reference: recipe.reference, source: portrait.path, palette: portrait.palettePath });
  assert.equal(checked.ok, true);
  const symbol = await call({ action: "process", type: "zodiac_symbol", name: "spring-symbol", reference: recipe.reference, source: portrait.path, palette: portrait.palettePath });
  assert.equal(symbol.ok, true, symbol.reason ?? symbol.check?.errors?.join(" "));
  assert.deepEqual(symbol.check.size, [16, 16]);
  assert(symbol.check.colors.includes("#000000"));
  assert.equal(symbol.check.alpha.partial, 0);
  assert.deepEqual(readPngSize(readFileSync(join(root, symbol.comparison))), { width: 34, height: 16 });
  assert.deepEqual(readPngSize(readFileSync(join(root, symbol.preview))), { width: 272, height: 128 });
  assert.equal(events.posts.length, 0);
  assert.equal(events.confirms, 0);
});

test("champion Move generation requests transparency while the delivered icon still needs transparent space", async (t) => {
  const { call, events } = fixture(t);
  events.raw = opaqueSquare;
  const result = await call({
    action: "generate", type: "champion_move", name: "shield",
    reference: "SKILL_BASTION_SKILL", palette: ["#ffffff"], prompt: "Raise the shield.",
  });
  assert.equal(events.posts[0].body.background, "transparent");
  assert.equal(result.ok, false);
  assert.equal(result.code, "CHECK_FAILED");
  assert.equal(result.check.alpha.transparent, 0);
});

test("Scroll generation requests transparency and still checks the final four corners", async (t) => {
  const { call, events, root } = fixture(t);
  events.raw = opaqueSquare;
  const prompt = "Illustrate a shield-shaped shockwave with a warm brown contour.";
  const result = await call({
    action: "generate", type: "scroll", name: "shockwave",
    reference: "SPELL_EARTHQUAKE", palette: ["#ffffff"], prompt,
  });
  assert.equal(events.posts[0].body.background, "transparent");
  assert.equal(events.posts[0].body.prompt, prompt);
  const refs = events.posts[0].body.image.map(uri => Buffer.from(uri.split(",")[1], "base64"));
  assert.equal(refs.length, 3);
  assert.deepEqual(refs[0], readFileSync(join(root, modDir, ".preview/static-art-shockwave/style-grid.png")));
  assert.deepEqual(refs[1], readFileSync(join(root, modDir, ".preview/static-art-shockwave/palette.png")));
  const guide = decodePng(refs[2]);
  assert.equal(guide.width, 1024);
  assert.equal(createHash("sha256").update(guide.rgba).digest("hex"), "13aba07869228bf365397e2cf9fbe979f6b414d8e02dcdd32b788935f4da673a");
  assert(result.check.clippedPixels > 0);
  assert.equal(result.ok, false);
  assert.equal(result.code, "CHECK_FAILED");
  assert.equal(result.check.alpha.transparentCorners, 0);
});

test("Zodiac Move preflight requires a same-slot original and a palette and refuses a concept image", async (t) => {
  const { call, root, events } = fixture(t);
  const palette = modDir + "/zodiac.gpl";
  writeFileSync(join(root, palette), "GIMP Palette\n0 0 0 Black\n228 124 50 Orange\n");
  const opts = { action: "generate", type: "zodiac_move", name: "spear", prompt: "Draw a spear.", palette };
  await assert.rejects(call(opts), /REFERENCE_REQUIRED/);
  await assert.rejects(call({ ...opts, reference: "SKILL_BASTION_SKILL" }), /INVALID_REFERENCE/);
  const selected = { ...opts, reference: "SKILL_HEAVENS_SPEAR" };
  await assert.rejects(call({ ...selected, palette: undefined }), /PALETTE_REQUIRED/);
  await assert.rejects(call({ ...selected, playerRef: "concept.png" }), /ZODIAC_MOVE_PLAYER_REF_UNSUPPORTED/);
  assert.equal(events.confirms, 0);
  assert.equal(events.posts.length, 0);
});

test("Zodiac Move trims only the oversized base in an existing PNG and reports blue-frame coverage", async (t) => {
  const { call, events, root } = fixture(t);
  const base = 0x423305ff;
  const gold = 0xe47c32ff;
  const pixel = (x, y) => 4 * (y * 48 + x);
  const radius = (x, y) => (x - 23.5) ** 2 + (y - 23.5) ** 2;
  const rgba = Buffer.alloc(48 * 48 * 4);
  const expected = Buffer.alloc(rgba.length);
  let removed = 0;
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      if (radius(x, y) > 23 ** 2) continue;
      rgba.writeUInt32BE(base, pixel(x, y));
      if (radius(x, y) <= 18.5 ** 2) expected.writeUInt32BE(base, pixel(x, y));
      else removed++;
    }
  }
  for (const [x, y, color] of [[24, 24, gold], [24, 2, gold], [0, 18, base]]) {
    // The gold protrusion touches the base. The distant dot shares its color.
    if (rgba.readUInt32BE(pixel(x, y)) === base && radius(x, y) > 18.5 ** 2) removed--;
    rgba.writeUInt32BE(color, pixel(x, y));
    expected.writeUInt32BE(color, pixel(x, y));
  }
  const source = modDir + "/before.png";
  const bytes = encodePng({ width: 48, height: 48, rgba });
  writeFileSync(join(root, source), bytes);
  const options = { type: "zodiac_move", reference: "SKILL_EARTHSHAKER", palette: ["#423305", "#e47c32"] };
  const before = await call({ ...options, action: "check", source });
  const result = await call({ ...options, action: "process", source, name: "trimmed" });
  assert.equal(result.ok, true);
  const png = readFileSync(join(root, result.path));
  const actual = decodePng(png).rgba;
  assert.equal(actual.readUInt32BE(pixel(24, 2)), gold);
  assert.equal(actual.readUInt32BE(pixel(0, 18)), base);
  assert.equal(actual.readUInt32BE(pixel(12, 4)), 0, "a pixel of the oversized flat base should become transparent");
  assert.deepEqual(actual, expected);
  assert.equal(result.trimmedBasePixels, removed);
  assert.equal(result.check.highlightCoveredPixels, 1, "the gold decoration may cover one blue-frame pixel");
  assert.equal(before.check.highlightCoveredPixels, 300);
  assert.deepEqual(readFileSync(join(root, source)), bytes);
  const repeated = await call({ ...options, action: "process", source: result.path, name: "repeated" });
  assert.equal(repeated.trimmedBasePixels, 0);
  assert.deepEqual(readFileSync(join(root, repeated.path)), png);
  assert.deepEqual(events, { posts: [], gets: 0, downloads: 0, confirms: 0 });
});

test("Zodiac Move trims separated arcs of one base and keeps disconnected decoration", async (t) => {
  const { call, root } = fixture(t);
  const base = 0x423305ff;
  const accent = 0xe47c32ff;
  const rgba = Buffer.alloc(48 * 48 * 4);
  const expected = Buffer.alloc(rgba.length);
  let removed = 0;
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const radius = (x - 23.5) ** 2 + (y - 23.5) ** 2;
      const offset = 4 * (y * 48 + x);
      if (x === 0 && y === 18) {
        rgba.writeUInt32BE(base, offset);
        expected.writeUInt32BE(base, offset);
      }
      if (radius > 22 ** 2) continue;
      const color = x === 23 || y === 23 ? accent : base;
      rgba.writeUInt32BE(color, offset);
      if (color === accent || radius <= 18.5 ** 2) expected.writeUInt32BE(color, offset);
      else removed++;
    }
  }
  const source = modDir + "/split-disk.png";
  writeFileSync(join(root, source), encodePng({ width: 48, height: 48, rgba }));
  const result = await call({ action: "process", type: "zodiac_move", source, name: "split-disk",
    palette: ["#423305", "#e47c32"], reference: "SKILL_HEAVENS_SPEAR" });
  assert.equal(result.ok, true);
  const actual = decodePng(readFileSync(join(root, result.path))).rgba;
  assert.equal(actual.readUInt32BE(4 * (6 * 48 + 12)), 0, "the detached-looking arc still belongs to the same base");
  assert.deepEqual(actual, expected);
  assert.equal(result.trimmedBasePixels, removed);
  assert.equal(result.hardTrimmedPixels, 0);
});

test("Zodiac Move uses the hard trim below 200 visible blue pixels but keeps exactly 200", async (t) => {
  const { call, root } = fixture(t);
  const frame = decodePng(readFileSync(new URL("../reference/art-samples/hud-frame/270-54-54-54.png", import.meta.url)));
  const blues = new Set([0x6497b9ff, 0x8abbdbff, 0xa8d4f0ff]);
  const border = [];
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      if (blues.has(frame.rgba.readUInt32BE(4 * ((y + 3) * 54 + x + 3)))) border.push(4 * (y * 48 + x));
    }
  }
  assert.equal(border.length, 300);
  const options = { type: "zodiac_move", palette: ["#423305", "#e47c32"], reference: "SKILL_HEAVENS_SPEAR" };
  for (const covered of [101, 100]) {
    const rgba = Buffer.alloc(48 * 48 * 4);
    for (const [n, offset] of border.slice(0, covered).entries()) {
      rgba.writeUInt32BE(n % 2 === 0 ? 0x423305ff : 0xe47c32ff, offset);
    }
    const center = 4 * (48 * 24 + 24);
    rgba.writeUInt32BE(0xe47c32ff, center);
    const source = modDir + `/frame-${covered}.png`;
    writeFileSync(join(root, source), encodePng({ width: 48, height: 48, rgba }));
    const before = await call({ ...options, action: "check", source });
    assert.equal(before.check.highlightCoveredPixels, covered);
    assert.equal(before.hardTrimmedPixels, undefined);
    const result = await call({ ...options, action: "process", source, name: `frame-${covered}` });
    assert.equal(result.ok, true);
    const expected = Buffer.from(rgba);
    if (covered === 101) for (const offset of border.slice(0, covered)) expected.writeUInt32BE(0, offset);
    assert.equal(result.check.highlightCoveredPixels, covered === 100 ? 100 : 0);
    assert.deepEqual(decodePng(readFileSync(join(root, result.path))).rgba, expected);
    assert.equal(result.trimmedBasePixels, 0);
    assert.equal(result.hardTrimmedPixels, covered === 100 ? 0 : 101);
    const repeated = await call({ ...options, action: "process", source: result.path, name: `repeat-${covered}` });
    assert.equal(repeated.hardTrimmedPixels, 0);
    assert.deepEqual(readFileSync(join(root, repeated.path)), readFileSync(join(root, result.path)));
  }
});

test("Zodiac Move sends the selected original, GPL swatch and true mask, then uses the first output", { skip: !nativeUnfake }, async (t) => {
  const { call, events, root } = fixture(t);
  const { references } = await call({ action: "refs", type: "zodiac_move" });
  const reference = references.find(({ id }) => id === "SKILL_CLUSTER_BOMB");
  const stock = readFileSync(new URL("../" + reference.path, import.meta.url));
  const canvas = [1024, 1024];
  const palette = modDir + "/zodiac.gpl";
  writeFileSync(join(root, palette), "GIMP Palette\n0 0 0 Black\n228 124 50 Orange\n");
  const rgba = Buffer.alloc(48 * 48 * 4);
  for (const x of [5, 6]) rgba.set([223, 122, 48, 255], 4 * (24 * 48 + x));
  const source = encodePng({ width: 48, height: 48, rgba });
  events.raw = prepareStaticReference(source, canvas).png;
  const prompt = "Draw one cluster of bombs with broad shadows.";
  const result = await call({ action: "generate", type: "zodiac_move", name: "cluster", reference: reference.path, palette, prompt });
  assert.equal(result.ok, true, (result.check?.errors ?? [result.code]).join(" "));
  assert.equal(result.check.clippedPixels, 1);
  assert.equal(result.check.alpha.transparentCorners, 4);
  assert.equal(result.check.alpha.partial, 0);
  assert.deepEqual(result.check.colors, ["#e47c32"]);
  for (const x of [5, 6]) rgba.set([228, 124, 50, 255], 4 * (24 * 48 + x));
  assert.deepEqual(decodePng(readFileSync(join(root, result.path))).rgba, rgba);
  const [post] = events.posts;
  assert.equal(post.url, arkPlanImageEndpoint);
  assert.equal(post.body.model, "doubao-seedream-5.5");
  assert.equal(post.body.background, "transparent");
  assert.equal(post.body.prompt, prompt);
  const uploads = post.body.image.map(uri => Buffer.from(uri.split(",")[1], "base64"));
  assert.equal(uploads.length, 3);
  assert.deepEqual(uploads[0], prepareStaticReference(stock, canvas).png);
  assert.deepEqual(uploads[1], createPaletteSwatch(["#000000", "#e47c32"]));
  assert.equal(createHash("sha256").update(decodePng(uploads[2]).rgba).digest("hex"), "d445e2d4af62455ccd8a8e66187206e7cdcc6d068aa8e3a4113e55f660383226");
  assert(result.artifacts.includes(`${modDir}/.preview/static-art-cluster/clip-guide.png`));
  assert.equal(events.downloads, 0);
});

function markFixtureAsLegacy(root, name) {
  const job = join(root, modDir, ".preview", "static-art-" + name);
  const { recipe } = JSON.parse(readFileSync(join(job, "request.json")));
  writeFileSync(join(job, "task.json"), JSON.stringify(recipe));
  writeFileSync(join(job, "task-id.txt"), "fixture-123\n");
  const resultPath = join(job, "result.json");
  const result = JSON.parse(readFileSync(resultPath));
  const { source, sourceSize, previewScale, ...rest } = result;
  writeFileSync(resultPath, JSON.stringify({ source, sourceSize, previewScale, taskId: "fixture-123", ...rest }, null, 2) + "\n");
  rmSync(join(job, "request.json"));
  return "fixture-123";
}

test("Zodiac Move generation trims once, and retrieving a historical untrimmed task preserves its artifacts", { skip: !nativeUnfake }, async (t) => {
  const { call, events, root } = fixture(t);
  const rgba = Buffer.alloc(48 * 48 * 4);
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      if ((x - 23.5) ** 2 + (y - 23.5) ** 2 <= 23 ** 2) rgba.writeUInt32BE(0x423305ff, 4 * (y * 48 + x));
    }
  }
  rgba.writeUInt32BE(0xe47c32ff, 4 * (24 * 48 + 24));
  const untrimmed = encodePng({ width: 48, height: 48, rgba });
  events.raw = prepareStaticReference(untrimmed, [1024, 1024]).png;
  const palette = ["#423305", "#e47c32"];
  const type = "zodiac_move";
  const name = "historic-disk";
  const task = await call({ action: "generate", type, name, reference: "SKILL_EARTHSHAKER", palette, prompt: "A bounded disk." });
  assert.equal(task.ok, true);
  assert(task.trimmedBasePixels > 0);
  assert.equal(task.check.highlightCoveredPixels, 0);
  const taskId = markFixtureAsLegacy(root, name);
  const resume = () => call({ action: "generate", type, name, taskId });
  assert.equal((await resume()).trimmedBasePixels, task.trimmedBasePixels);

  const job = join(root, modDir, ".preview", "static-art-" + name);
  const resultPath = join(job, "result.json");
  const record = JSON.parse(readFileSync(resultPath, "utf8"));
  const style = readFileSync(join(job, "style.png"));
  record.check = checkStatic(untrimmed, { type, palette });
  delete record.hardTrimmedPixels;
  record.trimmedBasePixels = 0;
  const previousRecord = JSON.stringify(record, null, 2) + "\n";
  writeFileSync(resultPath, previousRecord);
  writeFileSync(join(root, task.path), untrimmed);
  writeFileSync(join(root, task.preview), padComparison(untrimmed, style, record.previewScale));
  writeFileSync(join(root, task.comparison), padComparison(untrimmed, style));
  const old = await resume();
  assert.equal(old.ok, true, old.code);
  assert.equal(old.trimmedBasePixels, 0);
  assert.equal(old.check.highlightCoveredPixels, 300);
  assert.deepEqual(readFileSync(join(root, old.path)), untrimmed);
  assert.equal(old.hardTrimmedPixels, 0);
  assert.equal(readFileSync(resultPath, "utf8"), previousRecord);

  delete record.check.highlightCoveredPixels;
  delete record.trimmedBasePixels;
  const oldRecord = JSON.stringify(record, null, 2) + "\n";
  writeFileSync(resultPath, oldRecord);
  assert.equal((await resume()).ok, true);
  assert.equal(readFileSync(resultPath, "utf8"), oldRecord);
  assert.equal(events.posts.length, 1);
  assert.equal(events.downloads, 0);
});

test("resuming a pre-mask Scroll keeps its receipt and returns the current clipping result", async t => {
  const { call, events, root } = fixture(t);
  events.raw = opaqueSquare;
  const task = await call({
    type: "scroll", action: "generate", name: "legacy", palette: ["#ffffff"],
    reference: "SPELL_GUARD", prompt: "Draw a shield."
  });
  const taskId = markFixtureAsLegacy(root, "legacy");
  const path = join(root, modDir, ".preview/static-art-legacy/result.json");
  const legacy = JSON.parse(readFileSync(path, "utf8"));
  delete legacy.check.clippedPixels;
  legacy.check.errors = legacy.check.errors.filter(e => !e.startsWith("The Scroll button clips"));
  const original = JSON.stringify(legacy, null, 2) + "\n";
  writeFileSync(path, original);
  const resume = () => call({ type: "scroll", action: "generate", name: "legacy", taskId });
  const result = await resume();
  assert.equal(result.code, "CHECK_FAILED");
  assert.equal(result.check.clippedPixels, task.check.clippedPixels);
  assert.equal(readFileSync(path, "utf8"), original);
  legacy.sourceSize = [1, 1];
  writeFileSync(path, JSON.stringify(legacy, null, 2) + "\n");
  assert.equal((await resume()).code, "OUTPUT_CONFLICT");
  assert.equal(events.posts.length, 1);
  assert.equal(events.downloads, 0);
});

test("common Scroll jobs send only their enlarged source and the real mask, including when the reference is a path", async t => {
  const { call, root, events } = fixture(t);
  const options = { type: "scroll", action: "generate", prompt: "Draw one emblem for the requested Scroll." };
  const refs = (await call({ type: "scroll", action: "refs" })).references;
  for (const [index, id] of ["SPELL_CHALLENGE_1", "SPELL_CHALLENGE_2", "SPELL_SACRIFICE_1"].entries()) {
    const ref = refs.find(item => item.id === id);
    const reference = index === 1 ? ref.path : id;
    const source = readFileSync(new URL("../" + ref.path, import.meta.url));
    const grid = prepareStaticReference(source, [1024, 1024]).png;
    events.raw = grid;
    const name = id.toLowerCase();
    const result = await call({ ...options, name, reference });
    assert.deepEqual(result.check.errors, []);
    assert.equal(result.check.clippedPixels, 0);
    const images = events.posts[index].body.image.map(uri => Buffer.from(uri.split(",")[1], "base64"));
    assert.equal(images.length, 2);
    assert.deepEqual(images[0], grid);
    assert.equal(createHash("sha256").update(decodePng(images[1]).rgba).digest("hex"), "13aba07869228bf365397e2cf9fbe979f6b414d8e02dcdd32b788935f4da673a");
    assert(!result.artifacts.some(file => /\/(palette\.(png|txt)|identity\.png)$/.test(file)));
    assert.equal((await call({ type: "scroll", action: "generate", name, prompt: options.prompt, reference })).code, "OUTPUT_EXISTS");
    const local = await call({ type: "scroll", action: "process", name: name + "_reprocess", source: result.raw });
    assert.equal(local.check.clippedPixels, 0);
    const recipe = JSON.parse(readFileSync(join(root, modDir, ".preview/static-art-" + name + "_reprocess/result.json"))).recipe;
    assert.equal(recipe.reference, reference);
    assert.equal(recipe.palette, undefined);
  }
  assert.equal(events.posts.length, 3);
});

test("Scroll pool validation runs before reading a forbidden swatch or requesting credits", async t => {
  const { call, events } = fixture(t);
  const options = { type: "scroll", action: "generate", name: "verify", prompt: "Draw an emblem." };
  await assert.rejects(call({ ...options, reference: "SPELL_SACRIFICE_1", palette: modDir + "/missing.gpl" }), /COMMON_SCROLL_PALETTE_UNSUPPORTED/);
  for (const reference of ["SPELL_GUARD", "SPELL_WHITE_WIND"]) {
    await assert.rejects(call({ ...options, reference }), /PALETTE_REQUIRED/);
  }
  assert.equal(events.confirms, 0);
  assert.equal(events.posts.length, 0);
});

test("a saved common Scroll with a champion palette resumes its recorded recipe without a new submission", async t => {
  const { call, root, events } = fixture(t);
  const original = readFileSync(new URL("../reference/art-samples/scroll-common/spell_sacrifice_1.png", import.meta.url));
  const { png, geometry } = prepareStaticReference(original, [1024, 1024]);
  const job = join(root, modDir, ".preview/static-art-old");
  mkdirSync(job, { recursive: true });
  const saved = JSON.stringify({
    version: 1, type: "scroll", region: "cn", reference: "SPELL_SACRIFICE_1", palette: ["#112233"],
    prompt: "A previously approved icon.", aspectRatio: "1:1", background: "opaque", geometry,
  });
  writeFileSync(join(job, "task.json"), saved);
  writeFileSync(join(job, "task-id.txt"), "fixture-123");
  writeFileSync(join(job, "raw.png"), png);
  const resumed = await call({ type: "scroll", action: "generate", name: "old", taskId: "fixture-123" });
  assert(resumed.ok);
  assert.deepEqual(resumed.check.colors, ["#112233"]);
  assert.equal(events.posts.length + events.gets + events.confirms, 0);
  assert.equal(readFileSync(join(job, "task.json"), "utf8"), saved);
});

test("resuming historical Scroll results updates the check without rewriting a saved rejection", async t => {
  const { call, root, events } = fixture(t);
  const ref = readFileSync(new URL("../reference/art-samples/scroll-champion/spell_aegis.png", import.meta.url));
  events.raw = prepareStaticReference(ref, [1024, 1024]).png;
  const result = await call({ type: "scroll", action: "generate", reference: "SPELL_AEGIS", name: "resume-clip", palette: ["#112233"], prompt: "A shield." });
  const taskId = markFixtureAsLegacy(root, "resume-clip");
  const path = join(root, modDir, ".preview/static-art-resume-clip/result.json");
  const legacy = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(legacy.check.clippedPixels, 8);
  legacy.check.ok = false;
  legacy.check.errors = ["The Scroll button clips 8 visible pixel(s)."];
  const saved = JSON.stringify(legacy, null, 2) + "\n";
  writeFileSync(path, saved);
  const resume = () => call({ type: "scroll", action: "generate", name: "resume-clip", taskId });
  const current = await resume();
  assert(current.ok);
  assert.deepEqual(current.check.errors, []);
  assert.equal(current.check.clippedPixels, 8);
  assert.equal(readFileSync(path, "utf8"), saved);
  legacy.check.errors.push("Unexpected other change");
  writeFileSync(path, JSON.stringify(legacy, null, 2) + "\n");
  assert.equal((await resume()).code, "OUTPUT_CONFLICT");
  assert.equal(events.posts.length, 1);
});
