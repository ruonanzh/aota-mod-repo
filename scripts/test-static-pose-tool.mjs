import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import register from "../.pi/extensions/generate-2d-asset.ts";
import { decodePng, encodePng, readPngSize } from "../.pi/lib/art-png.ts";
import { blitNearest, newImage } from "../.pi/lib/static-art.ts";
import { checkStaticPose, runStaticPoseTool, STATIC_POSE_REFERENCE } from "../.pi/lib/static-pose-tool.ts";
import { useDesktopUiState } from "./fixtures/desktop-ui-state.mjs";

const dialog = { title: "Fixture", message: "Fixture" };
const config = {
  billing: "agent-plan", region: "global", confirmBeforeUse: true,
  baseUrl: "https://ark.ap-southeast.bytepluses.com/api/plan/v3",
  apiKey: "fixture-key", models: { image: "dola-seedream-5.5", video: "dreamina-seedance-2.5-flash" },
};
const ref = readFileSync(new URL("../" + STATIC_POSE_REFERENCE, import.meta.url));

function fixturePng(width = 1200, height = 1020) {
  const rgba = Buffer.alloc(width * height * 4);
  rgba.fill(Buffer.from([255, 0, 255, 255]));
  for (let y = 330; y < 780 && y < height; y++) {
    for (let x = 420; x < 780 && x < width; x++) {
      rgba.set([17, 24, 39, 255], (y * width + x) * 4);
    }
  }
  return encodePng({ width, height, rgba });
}

function fixture(t, approved = true) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "aota-static-pose-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  useDesktopUiState(t, cwd);
  const modDir = "your_mods/sample";
  const mod = join(cwd, modDir);
  const playerRef = modDir + "/.preview/concept.png";
  const palette = modDir + "/.preview/palette.gpl";
  mkdirSync(join(mod, ".preview"), { recursive: true });
  const concept = fixturePng(80, 56);
  writeFileSync(join(cwd, playerRef), concept);
  writeFileSync(join(cwd, palette), "GIMP Palette\nName: Test\n#\n17 24 39\n233 226 214\n");
  const calls = [];
  let confirmations = 0;
  const ctx = {
    cwd,
    hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: mod } }] },
    ui: { confirm: async () => { confirmations++; return approved; } },
  };
  const reply = { png: fixturePng() };
  const dependencies = {
    getConfig: () => config,
    fetch: async (url, request) => {
      calls.push({ url, request, body: JSON.parse(request.body) });
      if (reply.httpStatus) return Response.json({ error: { code: "InvalidParameter", message: "sensitive detail" } }, { status: reply.httpStatus });
      return Response.json({ data: [{ b64_json: reply.png.toString("base64") }] });
    },
  };
  const params = { modDir, name: "pose", playerRef, palette, prompt: "Draw a pose. Use only these colors: <palette_colors>." };
  return { cwd, concept, calls, reply, ctx, dependencies, params, confirms: () => confirmations, run: (patch = {}, signal) =>
    runStaticPoseTool({ getSettings: () => ({}) }, ctx, { ...params, ...patch }, signal, dialog, dependencies) };
}

test("Bastion reference preserves every original idle pixel and aligns the game ground origin", () => {
  const original = decodePng(readFileSync(new URL("../reference/art-samples/animation/idle_forward/bastion.apng", import.meta.url)));
  assert.deepEqual([original.width, original.height], [56, 48]);
  const frame = newImage(1200, 1020);
  blitNearest(frame, original, (38 - 28) * 15, (50 - 36) * 15, 15);
  const reference = decodePng(ref);
  assert.deepEqual([reference.width, reference.height], [1200, 1020]);
  assert.equal(reference.rgba.equals(frame.rgba), true);
});

test("sends the full-size Bastion reference and compares both complete 80x68 frames", async t => {
  const { cwd, concept, calls, confirms, reply, run } = fixture(t);
  const firstReference = decodePng(ref);
  const result = await run();
  assert.equal(confirms(), 1);
  assert.equal(calls.length, 1);
  const [{ url, request, body }] = calls;
  assert.equal(url, config.baseUrl + "/images/generations");
  assert.equal(new Headers(request.headers).get("Authorization"), "Bearer fixture-key");
  assert.deepEqual(body, {
    model: config.models.image,
    image: [ref, concept].map(bytes => "data:image/png;base64," + bytes.toString("base64")),
    prompt: "Draw a pose. Use only these colors: #111827, #e9e2d6.",
    size: "1200x1020",
    output_format: "png",
    response_format: "b64_json",
    background: "opaque",
    watermark: false,
  });
  assert.equal(result.ok, true);
  assert.equal(result.reference, STATIC_POSE_REFERENCE);
  assert.deepEqual(readFileSync(join(cwd, result.raw)), reply.png);
  assert.deepEqual(result.size, [80, 68]);
  const frame = decodePng(readFileSync(join(cwd, result.path)));
  assert.deepEqual([frame.width, frame.height], [80, 68]);
  assert.deepEqual([...frame.rgba.subarray(0, 4)], [0, 0, 0, 0]);
  assert.deepEqual([...frame.rgba.subarray((24 * 80 + 31) * 4, (24 * 80 + 31) * 4 + 4)], [17, 24, 39, 255]);
  const preview = decodePng(readFileSync(join(cwd, result.preview)));
  assert.deepEqual([preview.width, preview.height], [648, 272]);
  const original = firstReference;
  for (let y = 0; y < 68; y++) {
    for (let x = 0; x < 80; x++) {
      const expected = ((y * 15 + 7) * original.width + x * 15 + 7) * 4;
      const actual = (y * 4 * preview.width + 328 + x * 4) * 4;
      assert.equal(preview.rgba[actual + 3], original.rgba[expected + 3]);
      if (original.rgba[expected + 3] !== 0) {
        assert.deepEqual(preview.rgba.subarray(actual, actual + 3), original.rgba.subarray(expected, expected + 3));
      }
    }
  }
  assert(!readFileSync(join(cwd, result.receipt), "utf8").includes("fixture-key"));
  assert.equal((await run()).code, "OUTPUT_EXISTS");
  assert.equal(calls.length, 1);
});

test("declining consent or invalid inputs cannot submit a static pose", async t => {
  const { cwd, calls, confirms, run } = fixture(t, false);
  await assert.rejects(run({ prompt: "Draw." }), /INVALID_PALETTE_PROMPT/);
  await assert.rejects(run({ playerRef: undefined }), /STATIC_POSE_CONCEPT_REQUIRED/);
  await assert.rejects(run({ palette: undefined }), /PALETTE_REQUIRED/);
  assert.equal(confirms(), 0);
  const result = await run();
  assert.equal(result.code, "ARK_GENERATION_NOT_CONFIRMED");
  assert.equal(confirms(), 1);
  assert.deepEqual(calls, []);
  assert.equal(existsSync(join(cwd, "your_mods/sample/.preview/static-pose-pose")), false);
});

test("preserves a valid but wrong-size Ark original and prevents a repeat submission", async t => {
  const { cwd, calls, reply, run } = fixture(t);
  reply.png = fixturePng(1024, 1024);
  const result = await run();
  assert.equal(result.code, "STATIC_POSE_SIZE_MISMATCH");
  assert.deepEqual(readFileSync(join(cwd, result.raw)), reply.png);
  assert.equal((await run()).code, "OUTPUT_EXISTS");
  assert.equal(calls.length, 1);
});

test("retains palette artwork in the source's upper 180 rows", async t => {
  const { cwd, reply, run } = fixture(t);
  const image = decodePng(reply.png);
  for (let y = 135; y < 165; y++) {
    for (let x = 570; x < 600; x++) image.rgba.set([233, 226, 214, 255], (y * image.width + x) * 4);
  }
  reply.png = encodePng(image);
  const result = await run();
  assert.equal(result.ok, true);
  assert.deepEqual(readFileSync(join(cwd, result.raw)), reply.png);
  const frame = decodePng(readFileSync(join(cwd, result.path)));
  assert.equal(frame.rgba.readUInt32BE((9 * frame.width + 38) * 4), 0xe9e2d6ff);
});

test("keeps failed HTTP responses out of results and retains the request receipt", async t => {
  const { cwd, calls, reply, run } = fixture(t);
  reply.httpStatus = 403;
  const result = await run();
  assert.equal(result.code, "ARK_IMAGE_REQUEST_FAILED");
  assert.equal(result.raw, undefined);
  assert(!JSON.stringify(result).includes("sensitive detail"));
  assert(existsSync(join(cwd, "your_mods/sample/.preview/static-pose-pose/request.json")));
  assert.equal((await run()).code, "OUTPUT_EXISTS");
  assert.equal(calls.length, 1);
});

test("checks the existing pose locally and reports the ground origin separately from the silhouette", async t => {
  const { cwd, ctx, params, calls, confirms } = fixture(t);
  const source = params.modDir + "/.preview/check.png";
  const rgba = Buffer.alloc(80 * 68 * 4);
  rgba.set([17, 24, 39, 255], (45 * 80 + 30) * 4);
  const bytes = encodePng({ width: 80, height: 68, rgba });
  writeFileSync(join(cwd, source), bytes);
  t.mock.method(globalThis, "fetch", () => assert.fail("A pose check must not use the network"));
  const result = await checkStaticPose(ctx, { modDir: params.modDir, source, palette: params.palette });
  assert.equal(result.ok, true);
  assert.equal(result.source, source);
  assert.deepEqual(result.groundOrigin, [38, 50]);
  assert.deepEqual(result.check.bounds, [30, 45, 1, 1]);
  assert.deepEqual(result.check.alpha, { opaque: 1, transparent: 5439, partial: 0 });
  assert.equal(result.check.paletteMismatches, 0);
  assert.deepEqual(readFileSync(join(cwd, source)), bytes);
  assert.deepEqual(calls, []);
  assert.equal(confirms(), 0);
  writeFileSync(join(cwd, source), encodePng({ width: 80, height: 56, rgba: rgba.subarray(0, 80 * 56 * 4) }));
  const oldSize = await checkStaticPose(ctx, { source, palette: params.palette });
  assert.deepEqual(oldSize.check.issues, ["size"]);
});

test("reports wrong size, partial alpha, missing transparency and out-of-palette pixels", async t => {
  const { cwd, ctx, params } = fixture(t);
  const source = params.modDir + "/.preview/bad.png";
  const rgba = Buffer.from([255, 0, 0, 128, 17, 24, 39, 255]);
  writeFileSync(join(cwd, source), encodePng({ width: 2, height: 1, rgba }));
  const result = await checkStaticPose(ctx, { modDir: params.modDir, source, palette: params.palette });
  assert.equal(result.ok, false);
  assert.equal(result.code, "CHECK_FAILED");
  assert.deepEqual(result.check.size, [2, 1]);
  assert.equal(result.check.paletteMismatches, 1);
  assert.deepEqual(result.check.issues, ["size", "background", "partial_alpha", "palette"]);
  await assert.rejects(checkStaticPose(ctx, { modDir: params.modDir, palette: params.palette }), /STATIC_POSE_SOURCE_REQUIRED/);
  await assert.rejects(checkStaticPose(ctx, { modDir: params.modDir, source }), /PALETTE_REQUIRED/);
  writeFileSync(join(cwd, source), encodePng({ width: 80, height: 68, rgba: Buffer.alloc(80 * 68 * 4) }));
  const empty = await checkStaticPose(ctx, { modDir: params.modDir, source, palette: params.palette });
  assert.deepEqual(empty.check.issues, ["empty"]);
  assert.equal(empty.check.bounds, null);
});

const sdk = new URL("../../pi-desktop/node_modules/@earendil-works/pi-coding-agent/dist/index.js", import.meta.url);
function registerArkFixture(t, cwd, fetch) {
  const agentDir = join(cwd, "agent");
  mkdirSync(agentDir);
  writeFileSync(join(agentDir, "auth.json"), JSON.stringify({
    "ark-agent-plan-global": { type: "api_key", key: config.apiKey },
  }));
  const oldAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(specifier === "@earendil-works/pi-coding-agent" ? sdk.href : specifier, context);
    },
  });
  t.after(() => {
    hook.deregister();
    if (oldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = oldAgentDir;
  });
  t.mock.method(globalThis, "fetch", fetch);
  let tool;
  register({
    registerTool: definition => { tool = definition; },
    getSettings: () => ({ "ark-agent-plan": { region: "global" } }),
  });
  assert.equal(tool.name, "generate_2d_asset");
  return tool;
}

test("the registered static_pose entry reads the active Pi credential and forbids overriding image 1",
  { skip: !existsSync(sdk) && "Install the sibling pi-desktop dependencies for the credential check." }, async t => {
    const { cwd, ctx, dependencies, params, calls } = fixture(t);
    const tool = registerArkFixture(t, cwd, dependencies.fetch);
    const call = (options = {}, signal) => tool.execute("static-pose", {
      ...params, action: "generate", type: "static_pose", ...options,
    }, signal, undefined, ctx);
    await assert.rejects(call({ reference: params.playerRef }), /INVALID_STATIC_POSE_OPTIONS/);
    assert.equal(calls.length, 0);
    const arkLocalization = {
      id: "asset.credits", provider: "ark", operation: "image", model: config.models.image,
      purpose: "Generate a battle starting frame",
    };
    for (const [arkSupport, response, code] of [
      [false, "unconfirmed", "ARK_GENERATION_NOT_CONFIRMED"],
      [true, "cancelled", "ARK_GENERATION_CANCELLED_BY_PLAYER"],
      [true, "unconfirmed", "ARK_GENERATION_NOT_CONFIRMED"],
    ]) {
      ctx.ui.supportedAssetCreditsProviders = arkSupport ? ["ark"] : undefined;
      ctx.ui.confirm = async (title, message) => {
        assert.equal(arkSupport, false);
        assert.equal(title, "Use Ark generation credits?");
        assert.match(message, /two reference images/);
        return false;
      };
      ctx.ui.confirmLocalizedResult = async (title, message, localization) => {
        assert.equal(arkSupport, true);
        assert.equal(title, "Use Ark generation credits?");
        assert.match(message, /two reference images/);
        assert.deepEqual(localization, arkLocalization);
        return response;
      };
      const denied = await call();
      assert.equal(denied.details.code, code);
      assert.match(denied.content[0].text, /No request was submitted to Ark and no generation credits were charged/);
      if (response === "cancelled") assert.match(denied.content[0].text, /player cancelled generation/i);
      assert.equal(calls.length, 0);
    }
    const interrupted = new AbortController();
    ctx.ui.confirmLocalizedResult = async () => {
      interrupted.abort();
      return "unconfirmed";
    };
    assert.equal((await call({}, interrupted.signal)).details.code, "ARK_GENERATION_NOT_CONFIRMED");
    assert.equal(calls.length, 0);
    let confirmedModel;
    ctx.ui.confirmLocalizedResult = async (_title, _message, localization) => {
      confirmedModel = localization.model;
      return "confirmed";
    };
    const result = await call();
    assert.equal(result.details.ok, true);
    assert.match(result.content[0].text, /^PASS: generate\ntype: static_pose\n/);
    assert(result.content[0].text.includes(`before unfake.\nraw: ${result.details.raw}`));
    assert(result.content[0].text.includes(`source for check.\npath: ${result.details.path}`));
    assert.match(result.content[0].text, /preview: your_mods\/sample\/\.preview\/static-pose-pose\/preview\.png/);
    assert.equal(calls.length, 1);
    assert.equal(confirmedModel, calls[0].body.model);
    assert.equal(calls[0].body.model, config.models.image);
    assert.equal(calls[0].body.image[0], "data:image/png;base64," + ref.toString("base64"));

    const checked = await tool.execute("static-pose-check", {
      action: "check", type: "static_pose", modDir: params.modDir,
      source: result.details.path, palette: params.palette,
    }, undefined, undefined, ctx);
    assert.equal(checked.details.ok, true);
    assert.match(checked.content[0].text, /^PASS: check\ntype: static_pose\n/);
    assert.match(checked.content[0].text, /groundOrigin: \[38,50\]/);

    await assert.rejects(tool.execute("static-pose-align", {
      action: "process", type: "static_pose", modDir: params.modDir, name: "aligned",
      source: result.details.raw, palette: params.palette,
    }, undefined, undefined, ctx), /INVALID_STATIC_POSE_OPTIONS/);
    assert.equal(calls.length, 1);
  });

test("single battle frame: preserve the approved input and exact prompt in a one-image Ark request",
  { skip: !existsSync(sdk) && "Install the sibling pi-desktop dependencies for the credential check." }, async t => {
    const { cwd, ctx, dependencies, params, reply, calls } = fixture(t);
    const tool = registerArkFixture(t, cwd, dependencies.fetch);
    const firstFrame = params.modDir + "/.preview/approved.png";
    const approved = fixturePng();
    writeFileSync(join(cwd, firstFrame), approved);
    const shield = decodePng(approved);
    shield.rgba.fill(Buffer.from([20, 160, 255, 255]), 4 * 1200 * 400, 4 * 1200 * 415);
    reply.png = encodePng(shield);
    const prompt = "  Raise the shield.\nKeep the pose. <palette_colors>  ";
    const input = { action: "generate", type: "single_battle_frame", clip: "mitigate_forward",
      modDir: params.modDir, name: "guard-v2", firstFrame, palette: params.palette, prompt };
    const call = (patch = {}) => tool.execute("single-frame", { ...input, ...patch }, undefined, undefined, ctx);
    ctx.ui.supportedAssetCreditsProviders = ["ark"];
    let consent = "cancelled";
    let confirmations = 0;
    ctx.ui.confirmLocalizedResult = async (_title, message, localization) => {
      confirmations++;
      assert.match(message, /one reference image/);
      assert.deepEqual(localization, {
        id: "asset.credits", provider: "ark", operation: "image", model: config.models.image,
        purpose: "Generate a single battle action frame",
      });
      return consent;
    };
    await assert.rejects(call({ clip: undefined }), /INVALID_BATTLE_FRAME_CLIP/);
    await assert.rejects(call({ clip: "release_forward" }), /INVALID_BATTLE_FRAME_CLIP/);
    await assert.rejects(call({ releaseRegisterFrame: 0 }), /INVALID_BATTLE_FRAME_OPTIONS/);
    await assert.rejects(call({ firstFrame: params.playerRef }), /INVALID_BATTLE_FRAME_FIRST_FRAME/);
    assert.equal(confirmations, 0);
    const cancelled = await call();
    assert.equal(cancelled.details.code, "ARK_GENERATION_CANCELLED_BY_PLAYER");
    assert.match(cancelled.content[0].text, /No request was submitted to Ark and no generation credits were charged/);
    assert.equal(calls.length, 0);

    consent = "confirmed";
    const result = await call();
    assert.equal(result.details.ok, true);
    assert.equal(result.details.clip, input.clip);
    assert.equal(result.details.firstFrame, firstFrame);
    assert.equal(confirmations, 2);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, {
      model: config.models.image, image: ["data:image/png;base64," + approved.toString("base64")], prompt,
      size: "1200x1020", output_format: "png", response_format: "b64_json", background: "opaque", watermark: false,
    });
    assert.deepEqual(readFileSync(join(cwd, result.details.raw)), reply.png);
    assert.match(result.content[0].text, /^PASS: generate\ntype: single_battle_frame\nclip: mitigate_forward\n/);
    assert.deepEqual(readPngSize(readFileSync(join(cwd, result.details.path))), { width: 80, height: 68 });
    const receipt = JSON.parse(readFileSync(join(cwd, result.details.receipt), "utf8"));
    assert.equal(receipt.clip, input.clip);
    assert.deepEqual(receipt.references, [firstFrame]);
    assert.deepEqual(receipt.addedColors, ["#14a0ff"]);
    assert.deepEqual(result.details.addedColors, receipt.addedColors);
    const checked = await call({ action: "check", name: undefined, firstFrame: undefined, prompt: undefined, source: result.details.path });
    assert.equal(checked.details.ok, true);
    assert.match(result.content[0].text, /addedColors: \["#14a0ff"\]/);
    assert.equal(receipt.firstFrameSha256, undefined);
    assert.equal(receipt.prompt, prompt);
    assert.equal((await call()).details.code, "OUTPUT_EXISTS");
    assert.equal(calls.length, 1);
  });

test("single battle frame: processes past full-resolution sources and keeps art inside the upper band", async t => {
  const { cwd, ctx, params } = fixture(t);
  const modDir = params.modDir;
  const firstFrame = modDir + "/.preview/approved.png";
  const source = modDir + "/.preview/action.png";
  const approved = fixturePng();
  const action = decodePng(approved);
  for (let y = 500; y < 530; y++) {
    for (let x = 390; x < 420; x++) action.rgba.set([17, 24, 39, 255], (y * action.width + x) * 4);
  }
  for (let y = 450; y < 465; y++) {
    action.rgba.fill(Buffer.from([255, 196, 36, 255]), (y * 1200 + 60) * 4, (y * 1200 + 360) * 4);
  }
  const raw = encodePng(action);
  writeFileSync(join(cwd, firstFrame), approved);
  writeFileSync(join(cwd, source), raw);
  const forbidden = () => assert.fail("Local processing and checking require neither credentials nor a network call");
  t.mock.method(globalThis, "fetch", forbidden);
  ctx.ui.confirm = forbidden;
  let tool;
  register({ registerTool: definition => { tool = definition; }, getSettings: forbidden });
  const common = { type: "single_battle_frame", clip: "dash_forward", modDir, palette: params.palette };
  const call = patch => tool.execute("local-frame", { ...common, ...patch }, undefined, undefined, ctx);
  const process = (patch = {}) => call({ action: "process", name: "charge", source, firstFrame, ...patch });
  await assert.rejects(process({ prompt: "Ignore me." }), /INVALID_BATTLE_FRAME_OPTIONS/);
  const result = await process();
  assert.equal(result.details.ok, true);
  assert.equal(result.details.raw, source);
  assert.equal(result.details.firstFrame, firstFrame);
  assert.match(result.content[0].text, /^PASS: process\ntype: single_battle_frame\nclip: dash_forward\n/);
  const receipt = JSON.parse(readFileSync(join(cwd, result.details.receipt), "utf8"));
  assert.equal(receipt.clip, "dash_forward");
  assert.equal(receipt.source, source);
  const finished = decodePng(readFileSync(join(cwd, result.details.path)));
  assert.equal(finished.rgba.readUInt32BE((30 * 80 + 8) * 4), 0xffc424ff);
  assert.deepEqual(receipt.addedColors, ["#ffc424"]);
  assert.match(result.content[0].text, /addedColors: \["#ffc424"\]/);
  assert.equal(receipt.firstFrame, firstFrame);
  const preview = decodePng(readFileSync(join(cwd, result.details.preview)));
  assert.deepEqual([preview.width, preview.height], [648, 272]);
  const alphaAt = (x, y) => preview.rgba[(y * preview.width + x) * 4 + 3];
  assert.equal(alphaAt(26 * 4, 34 * 4), 255);
  assert.equal(alphaAt(328 + 26 * 4, 34 * 4), 0);
  assert.equal(alphaAt(28 * 4, 34 * 4), 255);
  assert.equal(alphaAt(328 + 28 * 4, 34 * 4), 255);
  const checked = await call({ action: "check", source: result.details.path });
  assert.equal(checked.details.ok, true);
  assert.match(checked.content[0].text, /^PASS: check\ntype: single_battle_frame\nclip: dash_forward\n/);
  assert.deepEqual(checked.details.groundOrigin, [38, 50]);
  assert.equal(checked.details.check.alpha.partial, 0);
  assert.equal(checked.details.check.paletteMismatches, 0);
  assert.deepEqual(readFileSync(join(cwd, source)), raw);
  assert.deepEqual(readFileSync(join(cwd, firstFrame)), approved);
  assert.equal((await process()).details.code, "OUTPUT_EXISTS");

  const invalidSource = modDir + "/.preview/invalid-action.png";
  writeFileSync(join(cwd, invalidSource), fixturePng(80, 56));
  const wrongSize = await process({ source: invalidSource, name: "wrong-size" });
  assert.equal(wrongSize.details.code, "BATTLE_FRAME_SIZE_MISMATCH");
  assert.equal(wrongSize.details.raw, invalidSource);
  await assert.rejects(process({ firstFrame: invalidSource, name: "wrong-first-size" }), /INVALID_BATTLE_FRAME_FIRST_FRAME/);
  for (let y = 135; y < 165; y++) {
    for (let x = 570; x < 600; x++) action.rgba.set([233, 226, 214, 255], (y * action.width + x) * 4);
  }
  const actionBytes = encodePng(action);
  writeFileSync(join(cwd, invalidSource), actionBytes);
  const resultWithUpperArt = await process({ source: invalidSource, firstFrame: invalidSource, name: "upper-art" });
  assert.equal(resultWithUpperArt.details.ok, true);
  const frame = decodePng(readFileSync(join(cwd, resultWithUpperArt.details.path)));
  assert.equal(frame.rgba.readUInt32BE((9 * frame.width + 38) * 4), 0xe9e2d6ff);
  assert.deepEqual(readFileSync(join(cwd, invalidSource)), actionBytes);
});
