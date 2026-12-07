import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import register from "../.pi/extensions/generate-2d-asset.ts";
import { decodePng, encodePng, readPngSize } from "../.pi/lib/art-png.ts";
import { alignStaticPose, STATIC_POSE_ANCHOR_GUIDE } from "../.pi/lib/static-pose-alignment.ts";
import { checkStaticPose, runStaticPoseTool, STATIC_POSE_REFERENCE } from "../.pi/lib/static-pose-tool.ts";

const dialog = { title: "Fixture", message: "Fixture" };
const config = {
  billing: "agent-plan", region: "global", confirmBeforeUse: true,
  baseUrl: "https://ark.ap-southeast.bytepluses.com/api/plan/v3",
  apiKey: "fixture-key", models: { image: "dola-seedream-5.5", video: "dreamina-seedance-2.5-flash" },
};
const ref = readFileSync(new URL("../" + STATIC_POSE_REFERENCE, import.meta.url));

function fixturePng(width = 1200, height = 840) {
  const rgba = Buffer.alloc(width * height * 4);
  rgba.fill(Buffer.from([255, 0, 255, 255]));
  for (let y = 150; y < 600 && y < height; y++) {
    for (let x = 420; x < 780 && x < width; x++) {
      rgba.set([17, 24, 39, 255], (y * width + x) * 4);
    }
  }
  return encodePng({ width, height, rgba });
}

function fixture(t, approved = true) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "aota-static-pose-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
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

test("sends the red ground plane in image 1 and shows clean original art in the preview", async t => {
  const { cwd, concept, calls, confirms, run } = fixture(t);
  const firstReference = decodePng(ref);
  const markerOffset = (645 * firstReference.width + 570) * 4;
  assert.deepEqual([...firstReference.rgba.subarray(markerOffset, markerOffset + 4)], [226, 70, 56, 255]);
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
    size: "1200x840",
    output_format: "png",
    response_format: "b64_json",
    background: "opaque",
    watermark: false,
  });
  assert.equal(result.ok, true);
  assert.equal(result.reference, STATIC_POSE_REFERENCE);
  assert.deepEqual(readPngSize(readFileSync(join(cwd, result.raw))), { width: 1200, height: 840 });
  const frame = decodePng(readFileSync(join(cwd, result.path)));
  assert.deepEqual([frame.width, frame.height], [80, 56]);
  assert.deepEqual([...frame.rgba.subarray(0, 4)], [0, 0, 0, 0]);
  assert.deepEqual([...frame.rgba.subarray((12 * 80 + 31) * 4, (12 * 80 + 31) * 4 + 4)], [17, 24, 39, 255]);
  const preview = decodePng(readFileSync(join(cwd, result.preview)));
  assert.deepEqual([preview.width, preview.height], [648, 224]);
  const original = decodePng(readFileSync(new URL("../reference/animation-templates/gladiator-idle-1200x840.png", import.meta.url)));
  for (let y = 0; y < 56; y++) {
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
  assert.equal(result.code, "CREDIT_DECLINED");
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

test("checks the existing pose locally and reports the template origin separately from the silhouette", async t => {
  const { cwd, ctx, params, calls, confirms } = fixture(t);
  const source = params.modDir + "/.preview/check.png";
  const rgba = Buffer.alloc(80 * 56 * 4);
  rgba.set([17, 24, 39, 255], (45 * 80 + 30) * 4);
  const bytes = encodePng({ width: 80, height: 56, rgba });
  writeFileSync(join(cwd, source), bytes);
  t.mock.method(globalThis, "fetch", () => assert.fail("A pose check must not use the network"));
  const result = await checkStaticPose(ctx, { modDir: params.modDir, source, palette: params.palette });
  assert.equal(result.ok, true);
  assert.equal(result.source, source);
  assert.deepEqual(result.groundOrigin, [38, 38]);
  assert.deepEqual(result.check.bounds, [30, 45, 1, 1]);
  assert.deepEqual(result.check.alpha, { opaque: 1, transparent: 4479, partial: 0 });
  assert.equal(result.check.paletteMismatches, 0);
  assert.deepEqual(readFileSync(join(cwd, source)), bytes);
  assert.deepEqual(calls, []);
  assert.equal(confirms(), 0);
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
  writeFileSync(join(cwd, source), encodePng({ width: 80, height: 56, rgba: Buffer.alloc(80 * 56 * 4) }));
  const empty = await checkStaticPose(ctx, { modDir: params.modDir, source, palette: params.palette });
  assert.deepEqual(empty.check.issues, ["empty"]);
  assert.equal(empty.check.bounds, null);
});

test("moves the midpoint of two contacts to the full-resolution ground origin", async t => {
  const { cwd, ctx, params, reply } = fixture(t);
  const source = params.modDir + "/.preview/original.png";
  const image = decodePng(reply.png);
  image.rgba.set([250, 25, 250, 255], 200 * 1200 * 4);
  image.rgba.set([17, 24, 39, 255], 201 * 1200 * 4);
  const input = encodePng(image);
  writeFileSync(join(cwd, source), input);
  t.mock.method(globalThis, "fetch", () => assert.fail("A local alignment must not use the network"));
  const result = await alignStaticPose(ctx, { ...params, source, feet: [[520, 590], [595, 545]] });
  assert.equal(result.ok, true);
  assert.deepEqual(readPngSize(readFileSync(new URL("../" + STATIC_POSE_ANCHOR_GUIDE, import.meta.url))),
    { width: 1200, height: 840 });
  assert.deepEqual(result.offset, [12, 2]);
  assert.deepEqual(result.midpoint, [558, 568]);
  assert.deepEqual(result.groundOrigin, [570, 570]);
  const aligned = decodePng(readFileSync(join(cwd, result.raw)));
  assert.deepEqual([aligned.width, aligned.height], [1200, 840]);
  const at = (x, y) => [...aligned.rgba.subarray((y * 1200 + x) * 4, (y * 1200 + x + 1) * 4)];
  assert.deepEqual(at(532, 592), [17, 24, 39, 255]);
  assert.deepEqual(at(430, 180), [255, 0, 255, 255]);
  assert.deepEqual(at(432, 152), [17, 24, 39, 255]);
  assert.deepEqual(at(0, 202), [250, 25, 250, 255]);
  assert.deepEqual(at(0, 203), [255, 0, 255, 255]);
  assert.deepEqual(readPngSize(readFileSync(join(cwd, result.path))), { width: 80, height: 56 });
  assert.deepEqual(readFileSync(join(cwd, source)), input);
});

test("rejects a foot point on the background and a translation that would clip visible artwork", async t => {
  const { cwd, ctx, params, reply } = fixture(t);
  const source = params.modDir + "/.preview/original.png";
  const value = decodePng(reply.png);
  value.rgba.set([17, 24, 39, 255], (500 * 1200 + 1199) * 4);
  writeFileSync(join(cwd, source), encodePng(value));
  await assert.rejects(alignStaticPose(ctx, { ...params, source, feet: [[520, 590], [520, 590]] }), /INVALID_STATIC_POSE_FEET/);
  assert.equal((await alignStaticPose(ctx, { ...params, source, feet: [[50, 50], [595, 545]] })).code, "STATIC_POSE_FOOT_BACKGROUND");
  assert.equal((await alignStaticPose(ctx, { ...params, source, feet: [[520, 590], [595, 545]] })).code, "STATIC_POSE_ALIGNMENT_CLIPS");
  assert.equal(existsSync(join(cwd, params.modDir, ".preview/static-pose-pose")), false);
});

const sdk = new URL("../../pi-desktop/node_modules/@earendil-works/pi-coding-agent/dist/index.js", import.meta.url);
test("the registered static_pose entry reads the active Pi credential and forbids overriding image 1",
  { skip: !existsSync(sdk) && "Install the sibling pi-desktop dependencies for the credential check." }, async t => {
    const { cwd, ctx, dependencies, params, calls } = fixture(t);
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
    t.mock.method(globalThis, "fetch", dependencies.fetch);
    let tool;
    register({
      registerTool: definition => { tool = definition; },
      getSettings: () => ({ "ark-agent-plan": { region: "global" } }),
    });
    assert.equal(tool.name, "generate_2d_asset");
    const call = (options = {}) => tool.execute("static-pose", {
      ...params, action: "generate", type: "static_pose", ...options,
    }, undefined, undefined, ctx);
    await assert.rejects(call({ reference: params.playerRef }), /INVALID_STATIC_POSE_OPTIONS/);
    assert.equal(calls.length, 0);
    const result = await call();
    assert.equal(result.details.ok, true);
    assert.match(result.content[0].text, /^PASS: generate\ntype: static_pose\n/);
    assert.match(result.content[0].text, /preview: your_mods\/sample\/\.preview\/static-pose-pose\/preview\.png/);
    assert(result.content[0].text.includes(`anchorGuide: ${STATIC_POSE_ANCHOR_GUIDE}`));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.model, config.models.image);
    assert.equal(calls[0].body.image[0], "data:image/png;base64," + ref.toString("base64"));

    const checked = await tool.execute("static-pose-check", {
      action: "check", type: "static_pose", modDir: params.modDir,
      source: result.details.path, palette: params.palette,
    }, undefined, undefined, ctx);
    assert.equal(checked.details.ok, true);
    assert.match(checked.content[0].text, /^PASS: check\ntype: static_pose\n/);
    assert.match(checked.content[0].text, /groundOrigin: \[38,38\]/);

    const aligned = await tool.execute("static-pose-align", {
      action: "process", type: "static_pose", modDir: params.modDir, name: "aligned",
      source: result.details.raw, palette: params.palette, feet: [[520, 590], [595, 545]],
    }, undefined, undefined, ctx);
    assert.equal(aligned.details.ok, true);
    assert.match(aligned.content[0].text, /^PASS: process\ntype: static_pose\n/);
    assert.match(aligned.content[0].text, /offset: \[12,2\]/);
    assert.match(aligned.content[0].text, /groundOrigin: \[570,570\]/);
    assert.deepEqual(readPngSize(readFileSync(join(cwd, aligned.details.raw))), { width: 1200, height: 840 });
    assert.equal(calls.length, 1);
  });
