import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import register from "../.pi/extensions/generate-2d-asset.ts";
import { decodePng, encodePng } from "../.pi/lib/art-png.ts";
import { arkPlanImageEndpoint, arkPngResponse, useArkImageCredential } from "./fixtures/ark-image.mjs";
import { useDesktopUiState } from "./fixtures/desktop-ui-state.mjs";

const purposeByType = {
  concept: "Generate champion concept art",
  zodiac_concept: "Generate Zodiac concept art",
  champion_face: "Generate a champion avatar",
  battle: "Generate a battle sprite sheet page",
};

test("the registered tool lists a same-slot reference in agent-visible content without provider credentials", async () => {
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

function conceptFixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "aota-ark-concept-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const modDir = "your_mods/sample";
  mkdirSync(join(cwd, modDir), { recursive: true });
  const guidePng = encodePng({ width: 48, height: 64, rgba: Buffer.alloc(48 * 64 * 4, 160) });
  const width = 1152, height = 1536;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 76; y < 436; y++) {
    rgba.fill(Buffer.from([179, 179, 179, 255]), 4 * (y * width + 64), 4 * (y * width + 320));
  }
  const rawPng = encodePng({ width, height, rgba });
  const guide = modDir + "/guide.png";
  writeFileSync(join(cwd, guide), guidePng);
  const events = { posts: [], confirmations: 0 };
  useArkImageCredential(t, cwd);
  const uiState = useDesktopUiState(t, cwd);
  let tool;
  register({
    registerTool: definition => { tool = definition; },
    getSettings: () => ({}),
  });
  const ctx = {
    cwd,
    hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: join(cwd, modDir) } }] },
    ui: { confirm: async () => { events.confirmations++; return true; } },
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, arkPlanImageEndpoint);
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer ark-fixture-key");
    events.posts.push({ body: JSON.parse(init.body) });
    return arkPngResponse(rawPng);
  });
  const call = (options, signal) => tool.execute("test", { action: "generate", type: "concept", modDir, name: "tailor", ...options }, signal, undefined, ctx);
  return { call, ctx, cwd, modDir, guide, guidePng, rawPng, events, uiState };
}

for (const [mode, params] of [
  ["explicit cancel", {}],
  ["timeout", {}],
  ["legacy false", {}],
  ["explicit cancel", { type: "zodiac_concept", styleRef: "SUMMON_FOCUS" }],
  ["explicit cancel", { type: "champion_face" }],
  ["explicit cancel", { type: "battle", template: "gladiator", page: 0, palette: ["#102030", "#d0e0f0"] }],
]) {
  const artType = params.type ?? "concept";
  test(`Ark ${mode} for ${artType} provides the exact denial result without submitting a task`, async t => {
    const { call, ctx, events } = conceptFixture(t);
    let requests = 0;
    ctx.ui = {
      supportedAssetCreditsProviders: ["ark"],
      confirm: async () => {
        assert.equal(mode, "legacy false");
        requests++;
        return false;
      },
    };
    if (mode !== "legacy false") {
      ctx.ui.confirmLocalizedResult = async (_title, _message, localization, options) => {
        assert.deepEqual(localization, {
          id: "asset.credits", provider: "ark", operation: "image", model: "doubao-seedream-5.5",
          purpose: purposeByType[artType],
        });
        assert.equal(options.timeout, 120_000);
        requests++;
        return mode === "explicit cancel" ? "cancelled" : "unconfirmed";
      };
    }
    const result = await call({ prompt: "Draw an armored tailor.", ...params });
    const cancelled = mode === "explicit cancel";
    assert.match(result.content[0].text, cancelled ? /^FAIL: ARK_GENERATION_CANCELLED_BY_PLAYER/ : /^FAIL: ARK_GENERATION_NOT_CONFIRMED/);
    assert.match(result.content[0].text, /No request was submitted to Ark and no generation credits were charged/);
    assert.equal(requests, 1);
    assert.equal(events.posts.length, 0);
  });
}

test("missing Ark credentials prevent confirmation and image requests", async t => {
  const { call, cwd, modDir, events } = conceptFixture(t);
  writeFileSync(join(cwd, "agent/auth.json"), "{}");
  const result = await call({ prompt: "Draw a tailor." });
  assert.equal(result.details.code, "ARK_KEY_REQUIRED");
  assert.equal(events.confirmations, 0);
  assert.equal(events.posts.length, 0);
  assert.equal(existsSync(join(cwd, modDir, ".preview/concept-art-tailor")), false);
});

test("an interrupted Ark confirmation is unconfirmed and cannot authorize submission", async t => {
  const { call, ctx, events } = conceptFixture(t);
  const controller = new AbortController();
  ctx.ui = {
    supportedAssetCreditsProviders: ["ark"],
    confirm: async () => assert.fail("expected detailed confirmation"),
    confirmLocalizedResult: async () => {
      controller.abort();
      return "confirmed";
    },
  };
  const result = await call({ prompt: "Draw an armored tailor." }, controller.signal);
  assert.equal(result.details.code, "ARK_GENERATION_NOT_CONFIRMED");
  assert.match(result.content[0].text, /No request was submitted to Ark and no generation credits were charged/);
  assert.equal(events.posts.length, 0);
});

test("a confirmed concept submits once, requests a transparent background and preserves the original PNG", async t => {
  const { call, ctx, cwd, rawPng, events } = conceptFixture(t);
  ctx.ui = {
    supportedAssetCreditsProviders: ["ark"],
    confirm: async () => false,
    confirmLocalizedResult: async () => {
      events.confirmations++;
      return "confirmed";
    },
  };
  const prompt = "Design a tailor with silver shears.";
  const result = await call({ prompt });
  assert.equal(result.details.ok, true);
  assert.match(result.content[0].text, /^PASS: generate\npath: .*\.png/m);
  const bytes = readFileSync(join(cwd, result.details.path));
  assert.deepEqual(bytes, rawPng);
  const image = decodePng(bytes);
  assert.deepEqual([image.width, image.height], [1152, 1536]);
  let transparentPixels = 0;
  for (let index = 3; index < image.rgba.length; index += 4) {
    if (image.rgba[index] === 0) transparentPixels++;
  }
  assert.equal(transparentPixels, 1152 * 1536 - 256 * 360);
  assert.equal(image.rgba[4 * (256 * 1152 + 192) + 3], 255);
  assert.deepEqual(events.posts, [{
    body: {
      prompt, model: "doubao-seedream-5.5", size: "1152x1536", background: "transparent",
      output_format: "png", response_format: "b64_json", watermark: false,
    },
  }]);
  assert.equal((await call({ prompt })).details.code, "OUTPUT_EXISTS");
  const job = join(cwd, result.details.path, "..");
  const receipt = readFileSync(join(job, "request.json"), "utf8");
  assert.equal(JSON.parse(receipt).provider, "ark");
  assert.equal(JSON.parse(receipt).prompt, prompt);
  assert.doesNotMatch(receipt, /ark-fixture-key|base64/);
  assert.equal(events.posts.length, 1);
  assert.equal(events.confirmations, 1);
});

test("a concept uploads the bound guide directly to Ark and shows the selected model", async t => {
  const { call, cwd, ctx, guide, guidePng, rawPng, events, uiState } = conceptFixture(t);
  writeFileSync(uiState, '{"language":"zh-CN"}');
  const prompt = "Keep the ivory mask in image 1. Add silver shears.";
  ctx.ui.supportedAssetCreditsProviders = ["ark"];
  ctx.ui.confirmLocalizedResult = async (_title, _message, localization) => {
    assert.deepEqual(localization, {
      id: "asset.credits", provider: "ark", operation: "image", model: "doubao-seedream-5.5",
      purpose: "生成勇士概念图",
    });
    return "confirmed";
  };
  const result = await call({ prompt, playerRef: guide });
  assert.equal(result.details.ok, true);
  assert.deepEqual(readFileSync(join(cwd, result.details.path)), rawPng);
  assert.equal(events.posts.length, 1);
  assert.equal(events.posts[0].body.prompt, prompt);
  assert.deepEqual(events.posts[0].body.image, ["data:image/png;base64," + guidePng.toString("base64")]);
});

test("only Ark video checks accept a task ID", async t => {
  const { call, events } = conceptFixture(t);
  for (const type of ["concept", "zodiac_concept", "upgrade", "battle"]) {
    await assert.rejects(call({ type, taskId: "old-task" }), /INVALID_TASK_ID/);
  }
  assert.equal(events.confirmations, 0);
  assert.equal(events.posts.length, 0);
});

test("concept rejects processing parameters and out-of-mod inputs", async t => {
  const { call, modDir, guide, events } = conceptFixture(t);
  await assert.rejects(call({ action: "process", source: guide }), /INVALID_CONCEPT_OPTIONS/);
  await assert.rejects(call({ prompt: "Draw", palette: ["#000000"] }), /INVALID_CONCEPT_OPTIONS/);
  await assert.rejects(call({ prompt: "Draw", playerRef: modDir + "/../guide.png" }), /INVALID_PATH/);
  assert.equal(events.confirmations, 0);
  assert.equal(events.posts.length, 0);
});


test("the previous reference key still uploads its PNG and conflicting keys fail before submission", async t => {
  const { call, guide, guidePng, events } = conceptFixture(t);
  const prompt = "Use the guide.";
  await assert.rejects(call({ prompt, identity: guide, playerRef: "your_mods/sample/other.png" }), /INVALID_PLAYER_REF/);
  assert.equal(events.posts.length, 0);
  const result = await call({ prompt, identity: guide });
  assert.equal(result.details.ok, true);
  assert.deepEqual(events.posts[0].body.image, ["data:image/png;base64," + guidePng.toString("base64")]);
});

test("the tool sends the selected original style first and the optional player design second", async t => {
  const { call, guide, guidePng, events } = conceptFixture(t);
  for (const [id, playerRef] of [["bastion", undefined], ["oracle", guide]]) {
    const result = await call({ name: id, prompt: "Draw the champion.", styleRef: id, playerRef });
    assert.equal(result.details.ok, true);
    const { body } = events.posts.at(-1);
    assert.equal(body.background, "transparent");
    const style = readFileSync(resolve(import.meta.dirname, "../reference/champion-portrait-style", id + ".png"));
    const expected = playerRef ? [style, guidePng] : [style];
    assert.deepEqual(body.image, expected.map(png => "data:image/png;base64," + png.toString("base64")));
  }
  assert.equal(events.posts.length, 2);
  assert.equal(events.confirmations, 2);
});

test("style IDs apply only to new champion concepts and must identify a bundled portrait", async t => {
  const { call, events } = conceptFixture(t);
  for (const styleRef of ["../oracle", "unknown", "oracle.png"]) {
    await assert.rejects(call({ prompt: "Draw", styleRef }), /INVALID_REFERENCE/);
  }
  await assert.rejects(call({ type: "battle", action: "refs", styleRef: "oracle" }), /INVALID_BATTLE_OPTIONS/);
  await assert.rejects(call({ type: "upgrade", action: "refs", styleRef: "oracle" }), /INVALID_STATIC_OPTIONS/);
  assert.equal(events.posts.length, 0);
  assert.equal(events.confirmations, 0);
});

test("playerRef sends original JPEG and WebP bytes after the bundled style", async t => {
  const { call, cwd, modDir, events } = conceptFixture(t);
  mkdirSync(join(cwd, modDir, ".preview"));
  for (const [ext, fixture, mime] of [["jpg", "jpg", "jpeg"], ["JPEG", "jpg", "jpeg"], ["WeBP", "webp", "webp"]]) {
    const source = ext === "jpg" && process.env.AOTA_ACCEPTANCE_PLAYER_JPG
      ? process.env.AOTA_ACCEPTANCE_PLAYER_JPG
      : new URL("./fixtures/player-ref/reference." + fixture, import.meta.url);
    const bytes = readFileSync(source);
    const playerRef = modDir + "/.preview/reference." + ext;
    writeFileSync(join(cwd, playerRef), bytes);
    const requestCount = events.posts.length;
    const result = await call({ name: "test-" + ext, styleRef: "sorcerer", playerRef, prompt: "Use image 2." });
    assert.equal(result.details.ok, true);
    assert.equal(events.posts.length, requestCount + 1);
    const refs = events.posts.at(-1).body.image;
    assert.equal(refs.length, 2);
    assert.match(refs[0], /^data:image\/png;base64,/);
    assert.equal(refs[1], "data:image/" + mime + ";base64," + bytes.toString("base64"));
    const archived = join(cwd, modDir, ".preview/concept-art-test-" + ext, "identity." + fixture);
    assert.deepEqual(readFileSync(archived), bytes);
  }
});

test("playerRef rejects mismatched formats, undersized dimensions and oversized files before consent", async t => {
  const { call, cwd, modDir, guidePng, events } = conceptFixture(t);
  const jpeg = readFileSync(new URL("./fixtures/player-ref/reference.jpg", import.meta.url));
  const frame = jpeg.indexOf(Buffer.from([255, 194]));
  assert(frame > 0);
  const small = Buffer.from(jpeg);
  small.writeUInt16BE(31, frame + 7);
  const webp = readFileSync(new URL("./fixtures/player-ref/reference.webp", import.meta.url));
  assert.equal(webp.toString("latin1", 12, 16), "VP8L");
  webp.writeUInt32LE(31 + (30 << 14), 21); // 32 by 31 pixels.
  for (const [file, data] of [["bad.jpg", guidePng], ["bad.webp", jpeg], ["short.jpg", small],
    ["short.webp", webp], ["large.jpeg", Buffer.alloc(20_000_001)]]) {
    const playerRef = modDir + "/" + file;
    writeFileSync(join(cwd, playerRef), data);
    await assert.rejects(call({ prompt: "Draw", playerRef }));
  }
  assert.equal(events.posts.length, 0);
  assert.equal(events.confirmations, 0);
});

test("new Scroll and Upgrade tasks reject concept inputs before consent or upload", async t => {
  const { call, events } = conceptFixture(t);
  for (const type of ["scroll", "upgrade"]) {
    for (const key of ["identity", "playerRef"]) {
      await assert.rejects(call({ type, [key]: "missing.png", prompt: "Draw an anchor." }), /PLAYER_REF_UNSUPPORTED/);
    }
  }
  assert.equal(events.confirmations, 0);
  assert.equal(events.posts.length, 0);
});

test("Scroll references label champion, conditional champion and common entries in the agent response", async () => {
  let tool;
  register({ registerTool(definition) { tool = definition; } });
  const result = await tool.execute("pool", { action: "refs", type: "scroll" }, undefined, undefined, { cwd: resolve(import.meta.dirname, "..") });
  for (const [id, pool] of [["SPELL_GUARD", "champion"], ["SPELL_WHITE_WIND", "champion"], ["SPELL_SACRIFICE_1", "common"]]) {
    assert.equal(result.details.references.find(ref => ref.id === id).pool, pool);
    assert.match(result.content[0].text, new RegExp("reference: " + id + " [^\\n]*pool=" + pool));
  }
});

test("the agent sees clipped pixels as a measurement alongside independent Scroll validation errors", async t => {
  const { call, cwd, modDir } = conceptFixture(t);
  const ref = new URL("../reference/art-samples/scroll-champion/spell_aegis.png", import.meta.url);
  const source = modDir + "/scroll.png";
  writeFileSync(join(cwd, source), readFileSync(ref));
  const check = options => call({ type: "scroll", action: "check", source, ...options });
  const valid = await check({});
  assert(valid.details.ok);
  assert.match(valid.content[0].text, /^PASS: check/);
  assert.match(valid.content[0].text, /clippedPixels: 8/);
  assert.doesNotMatch(valid.content[0].text, /NEXT:|padding/);
  const invalid = await check({ palette: ["#ffffff"] });
  assert(!invalid.details.ok);
  assert.match(invalid.content[0].text, /outside the palette/);
  assert.match(invalid.content[0].text, /clippedPixels: 8/);
  assert.match(invalid.content[0].text, /NEXT: Check the input image, palette, and reported dimensions/);
});

test("each finished design card supplies the owning assistant with the Markdown pair at its rendering turn", async t => {
  const { cwd, ctx, modDir } = conceptFixture(t);
  const hooks = {}, delivered = [];
  let tool;
  register({
    registerTool: value => { tool = value; },
    on: (name, handler) => { hooks[name] = handler; },
    sendMessage: (message, options) => { delivered.push(message); assert.equal(options.triggerTurn, false); },
  });
  const source = modDir + "/original.png";
  writeFileSync(join(cwd, source), readFileSync(new URL("../reference/art-samples/scroll-champion/spell_guard.png", import.meta.url)));
  ctx.sessionManager.getSessionId = () => "current";
  const turnEnd = (context = ctx) => hooks.turn_end({ message: { content: [] } }, context);
  for (const [i, name] of ["star-veil", "compass"].entries()) {
    const job = modDir + "/.preview/static-art-" + name;
    const result = await tool.execute("process", { type: "scroll", action: "process", modDir, name, source }, undefined, undefined, ctx);
    assert(result.details.ok);
    await turnEnd();
    assert.equal(delivered.length, i);
    const card = job + "/design-card.modpage.html";
    const html = '<!doctype html><html lang="zh-CN"><title>图标 [A]</title>' + " ".repeat(8192) + String(i);
    writeFileSync(join(cwd, card), html);
    await turnEnd({ ...ctx, sessionManager: { ...ctx.sessionManager, getSessionId: () => "other" } });
    assert.equal(delivered.length, i);
    await Promise.all([turnEnd(), turnEnd()]);
    await turnEnd();
    assert.equal(delivered.length, i + 1);
    assert.equal(delivered[i].customType, "pi-desktop-editor-saved");
    assert.deepEqual(delivered[i].details, {
      path: card,
      revision: createHash("sha256").update(html, "utf8").digest("hex").slice(0, 32),
    });
    assert.equal(delivered[i].display, false);
    assert(delivered[i].content.includes("before its tool calls"));
    assert(delivered[i].content.includes("!["));
    assert(delivered[i].content.includes("](" + job + "/asset.png)"));
    assert(delivered[i].content.includes("](" + card + ")"));
    assert(delivered[i].content.includes("\\[A\\]"));
  }
});

test("Zodiac concept sends a native Zodiac style reference and independent player image", async t => {
  const { call, events, guide, cwd } = conceptFixture(t);
  const result = await call({
    type: "zodiac_concept", styleRef: "SUMMON_FOCUS", playerRef: guide,
    prompt: "A copper snail surrounded by a teal spring.",
  });
  assert(result.details.ok);
  assert.equal(result.details.type, "zodiac_concept");
  assert.equal(events.posts.length, 1);
  const [{ body }] = events.posts;
  assert.equal(body.background, "transparent");
  assert.equal(body.image.length, 2);
  const readUrl = index => Buffer.from(body.image[index].split(",")[1], "base64");
  assert.equal(decodePng(readUrl(0)).width, 1152);
  assert.deepEqual(readUrl(1), readFileSync(join(cwd, guide)));
  assert.match(result.details.path, /\/raw\.png$/);
});
