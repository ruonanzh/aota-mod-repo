import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import register from "../.pi/extensions/generate-2d-asset.ts";
import { decodePng, encodePng } from "../.pi/lib/art-png.ts";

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

function conceptFixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "aota-meshy-concept-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const modDir = "your_mods/sample";
  mkdirSync(join(cwd, modDir), { recursive: true });
  const guidePng = encodePng({ width: 48, height: 64, rgba: Buffer.alloc(48 * 64 * 4, 160) });
  const width = 384, height = 512;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 76; y < 436; y++) {
    rgba.fill(Buffer.from([179, 179, 179, 255]), 4 * (y * width + 64), 4 * (y * width + 320));
  }
  const rawPng = encodePng({ width, height, rgba });
  const guide = modDir + "/guide.png";
  writeFileSync(join(cwd, guide), guidePng);
  const events = { posts: [], confirmations: 0, downloads: 0, abort: undefined };
  let tool;
  register({
    registerTool: definition => { tool = definition; },
    getSettings: () => ({ meshy: { region: "cn", confirmBeforeUse: true } }),
  });
  const ctx = {
    cwd,
    hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: join(cwd, modDir) } }] },
    modelRegistry: { getApiKeyForProvider: async provider => {
      assert.equal(provider, "meshy-cn");
      return "msy_fixture";
    } },
    ui: { confirm: async () => { events.confirmations++; return true; } },
  };
  const api = "https://api.meshy.cn/openapi/v2";
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === api + "/text-to-image" || url === api + "/image-to-image") {
      assert.equal(init.method, "POST");
      events.posts.push({ endpoint: url.slice(api.length), body: JSON.parse(init.body) });
      return Response.json({ id: "concept-fixture" }, { status: 202, headers: { "Retry-After": "0" } });
    }
    if (url === api + "/tasks/concept-fixture") {
      events.abort?.abort();
      init.signal.throwIfAborted();
      return Response.json({ id: "concept-fixture", status: "SUCCEEDED", output: { image_urls: ["https://cdn.example.test/concept.png"] } });
    }
    if (url === "https://cdn.example.test/concept.png") {
      assert.equal(new Headers(init.headers).get("Authorization"), null);
      events.downloads++;
      return new Response(rawPng);
    }
    assert.fail("Unexpected network request");
  });
  const call = (options, signal) => tool.execute("test", { action: "generate", type: "concept", modDir, name: "tailor", ...options }, signal, undefined, ctx);
  return { call, ctx, cwd, modDir, guide, guidePng, rawPng, events };
}

for (const [mode, params] of [
  ["explicit cancel", {}],
  ["timeout", {}],
  ["legacy false", {}],
  ["explicit cancel", { type: "champion_face" }],
  ["explicit cancel", { type: "battle", template: "gladiator", page: 0, palette: ["#102030", "#d0e0f0"] }],
]) {
  const artType = params.type ?? "concept";
  test(`Meshy ${mode} for ${artType} provides the exact denial result without submitting a task`, async t => {
    const { call, ctx, events } = conceptFixture(t);
    let requests = 0;
    ctx.ui = {
      supportsAssetCreditsConfirmation: true,
      confirm: async () => assert.fail("expected localized confirmation"),
      confirmLocalized: async () => {
        assert.equal(mode, "legacy false");
        requests++;
        return false;
      },
    };
    if (mode !== "legacy false") {
      ctx.ui.confirmLocalizedResult = async (_title, _message, localization, options) => {
        assert.deepEqual(localization, { id: "asset.credits", provider: "meshy", operation: "image" });
        assert.equal(options.timeout, 120_000);
        requests++;
        return mode === "explicit cancel" ? "cancelled" : "unconfirmed";
      };
    }
    const result = await call({ prompt: "Draw an armored tailor.", ...params });
    const reason = mode === "explicit cancel"
      ? "The player selected Cancel in the Meshy confirmation dialog."
      : "Meshy generation was not confirmed.";
    assert.equal(result.content[0].text, [
      "FAIL: CREDIT_DECLINED",
      `reason: ${reason} No Meshy task was submitted and no Meshy credits were charged.`,
      "NEXT: Tell the player what happened. Wait for the player to request another generation.",
    ].join("\n"));
    assert.equal(requests, 1);
    assert.equal(events.posts.length, 0);
  });
}

test("Meshy confirmation cannot authorize submission after the player stops the turn", async t => {
  const { call, ctx, events } = conceptFixture(t);
  const controller = new AbortController();
  ctx.ui = {
    supportsAssetCreditsConfirmation: true,
    confirm: async () => assert.fail("expected detailed confirmation"),
    confirmLocalizedResult: async () => {
      controller.abort();
      return "confirmed";
    },
  };
  const result = await call({ prompt: "Draw an armored tailor." }, controller.signal);
  assert.equal(result.details.code, "CANCELLED");
  assert.equal(events.posts.length, 0);
});

test("a confirmed concept submits once, requests an opaque background and preserves the original PNG", async t => {
  const { call, ctx, cwd, rawPng, events } = conceptFixture(t);
  ctx.ui = {
    supportsAssetCreditsConfirmation: true,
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
  assert.deepEqual([image.width, image.height], [384, 512]);
  let transparentPixels = 0;
  for (let index = 3; index < image.rgba.length; index += 4) {
    if (image.rgba[index] === 0) transparentPixels++;
  }
  assert.equal(transparentPixels, 384 * 512 - 256 * 360);
  assert.equal(image.rgba[4 * (256 * 384 + 192) + 3], 255);
  assert.deepEqual(events.posts, [{
    endpoint: "/text-to-image",
    body: { prompt, ai_model: "gpt-image-2-6-sunburst", aspect_ratio: "3:4", background: "opaque" },
  }]);
  const reread = await call({ taskId: result.details.taskId });
  assert.equal(reread.details.path, result.details.path);
  assert.equal(events.posts.length, 1);
  assert.equal(events.confirmations, 1);
  assert.equal(events.downloads, 1);
});

test("a concept uploads the bound guide and resumes a cancelled Meshy task without another submission", async t => {
  const { call, cwd, guide, guidePng, rawPng, events } = conceptFixture(t);
  const prompt = "Keep the ivory mask in image 1. Add silver shears.";
  events.abort = new AbortController();
  const cancelled = await call({ prompt, playerRef: guide }, events.abort.signal);
  assert.equal(cancelled.details.code, "CANCELLED");
  assert.match(cancelled.content[0].text, /taskId: concept-fixture/);
  delete events.abort;
  const result = await call({ taskId: cancelled.details.taskId });
  assert.equal(result.details.ok, true);
  assert.deepEqual(readFileSync(join(cwd, result.details.path)), rawPng);
  assert.equal(events.posts.length, 1);
  assert.equal(events.posts[0].endpoint, "/image-to-image");
  assert.equal(events.posts[0].body.prompt, prompt);
  assert.equal(events.posts[0].body.background, "opaque");
  assert.deepEqual(events.posts[0].body.reference_image_urls, ["data:image/png;base64," + guidePng.toString("base64")]);
  assert.equal(events.confirmations, 1);
});

test("concept rejects processing parameters, out-of-mod inputs and options that could change a resumed task", async t => {
  const { call, modDir, guide, events } = conceptFixture(t);
  await assert.rejects(call({ action: "process", source: guide }), /INVALID_CONCEPT_OPTIONS/);
  await assert.rejects(call({ prompt: "Draw", palette: ["#000000"] }), /INVALID_CONCEPT_OPTIONS/);
  await assert.rejects(call({ prompt: "Draw", playerRef: modDir + "/../guide.png" }), /INVALID_PATH/);
  await assert.rejects(call({ playerRef: guide, taskId: "concept-fixture" }), /INVALID_RESUME_OPTIONS/);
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
  assert.deepEqual(events.posts[0].body.reference_image_urls, ["data:image/png;base64," + guidePng.toString("base64")]);
});

test("the tool sends the selected original style first and the optional player design second", async t => {
  const { call, guide, guidePng, events } = conceptFixture(t);
  for (const [id, playerRef] of [["bastion", undefined], ["oracle", guide]]) {
    const result = await call({ name: id, prompt: "Draw the champion.", styleRef: id, playerRef });
    assert.equal(result.details.ok, true);
    const { endpoint, body } = events.posts.at(-1);
    assert.equal(endpoint, "/image-to-image");
    assert.equal(body.background, "opaque");
    const style = readFileSync(resolve(import.meta.dirname, "../reference/champion-portrait-style", id + ".png"));
    const expected = playerRef ? [style, guidePng] : [style];
    assert.deepEqual(body.reference_image_urls, expected.map(png => "data:image/png;base64," + png.toString("base64")));
    assert.equal((await call({ name: id, taskId: result.details.taskId })).details.path, result.details.path);
  }
  assert.equal(events.posts.length, 2);
  assert.equal(events.confirmations, 2);
});

test("style IDs apply only to new champion concepts and must identify a bundled portrait", async t => {
  const { call, events } = conceptFixture(t);
  for (const styleRef of ["../oracle", "unknown", "oracle.png"]) {
    await assert.rejects(call({ prompt: "Draw", styleRef }), /INVALID_REFERENCE/);
  }
  await assert.rejects(call({ taskId: "concept-fixture", styleRef: "oracle" }), /INVALID_RESUME_OPTIONS/);
  await assert.rejects(call({ type: "battle", action: "refs", styleRef: "oracle" }), /INVALID_BATTLE_OPTIONS/);
  await assert.rejects(call({ type: "upgrade", action: "refs", styleRef: "oracle" }), /INVALID_STATIC_OPTIONS/);
  assert.equal(events.posts.length, 0);
  assert.equal(events.confirmations, 0);
});

test("playerRef sends original JPEG and WebP bytes after the bundled style", async t => {
  const { call, cwd, modDir, events } = conceptFixture(t);
  for (const [ext, fixture, mime] of [["jpg", "jpg", "jpeg"], ["JPEG", "jpg", "jpeg"], ["WeBP", "webp", "webp"]]) {
    const bytes = readFileSync(new URL("./fixtures/player-ref/reference." + fixture, import.meta.url));
    const playerRef = modDir + "/reference." + ext;
    writeFileSync(join(cwd, playerRef), bytes);
    const result = await call({ name: "test-" + ext, styleRef: "sorcerer", playerRef, prompt: "Use image 2." });
    assert.equal(result.details.ok, true);
    const refs = events.posts.at(-1).body.reference_image_urls;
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
    writeFileSync(join(cwd, job, "design-card.modpage.html"), '<!doctype html><html lang="zh-CN"><title>图标 [A]</title>');
    await turnEnd({ ...ctx, sessionManager: { ...ctx.sessionManager, getSessionId: () => "other" } });
    assert.equal(delivered.length, i);
    await turnEnd();
    await turnEnd();
    assert.equal(delivered.length, i + 1);
    assert.equal(delivered[i].display, false);
    assert(delivered[i].content.includes("before its tool calls"));
    assert(delivered[i].content.includes("!["));
    assert(delivered[i].content.includes("](" + job + "/asset.png)"));
    assert(delivered[i].content.includes("](" + job + "/design-card.modpage.html)"));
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
  const [{ body, endpoint }] = events.posts;
  assert.equal(endpoint, "/image-to-image");
  assert.equal(body.background, "opaque");
  assert.equal(body.reference_image_urls.length, 2);
  const readUrl = index => Buffer.from(body.reference_image_urls[index].split(",")[1], "base64");
  assert.equal(decodePng(readUrl(0)).width, 1152);
  assert.deepEqual(readUrl(1), readFileSync(join(cwd, guide)));
  assert.match(result.details.path, /\/raw\.png$/);
});
