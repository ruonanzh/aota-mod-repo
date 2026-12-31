import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodePng, encodePng } from "../.pi/lib/art-png.ts";
import { runBattleVideoTool } from "../.pi/lib/battle-video-tool.ts";
import { findVideoDecoder } from "../.pi/lib/battle-video-decode.ts";

const config = {
  billing: "agent-plan", region: "global", confirmBeforeUse: true,
  baseUrl: "https://ark.ap-southeast.bytepluses.com/api/plan/v3", apiKey: "fixture-secret",
  models: { image: "fixture-image", video: "fixture-video" },
};
const dialog = { title: "Fixture", message: "Fixture" };
const taskId = "cgt-fixture";
const videoUrl = "https://video.example.test/signed.mp4?token=fixture-private";
const palette = ["#111827", "#e9e2d6"];
const prompt = "  Use the approved style.\nPreserve the last pose.  ";

function fixture(t, action = "generate", clip = "release_forward") {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "aota-video-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const modDir = "your_mods/sample";
  const firstFrame = `${modDir}/approved.png`;
  const source = `${modDir}/original.mp4`;
  const job = `${modDir}/.preview/battle-video-${clip}-video`;
  mkdirSync(join(cwd, modDir), { recursive: true });
  const rgba = Buffer.alloc(1200 * 1020 * 4).fill(Buffer.from([255, 0, 255, 255]));
  for (let y = 480; y < 750; y++) {
    rgba.fill(Buffer.from([17, 24, 39, 255]), (y * 1200 + 480) * 4, (y * 1200 + 660) * 4);
  }
  const png = encodePng({ width: 1200, height: 1020, rgba });
  writeFileSync(join(cwd, firstFrame), png);
  const calls = [];
  const confirms = [];
  const response = { confirmation: "confirmed", status: "succeeded" };
  const ctx = {
    cwd, hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: modDir } }] },
    ui: { supportedAssetCreditsProviders: ["ark"],
      confirmLocalizedResult: async (_title, _message, localization) => {
        confirms.push(localization);
        return response.confirmation;
      } },
  };
  const dependencies = {
    getConfig: () => config,
    fetch: async (url, request) => {
      calls.push({ url, method: request.method, headers: request.headers, body: request.body });
      if (request.method === "POST") return Response.json({ id: taskId });
      if (String(url) === videoUrl) return new Response(response.video);
      assert.equal(readFileSync(join(cwd, job, "task-id.txt"), "utf8").trim(), taskId);
      response.poll?.();
      return Response.json({ id: taskId, status: response.status, content: { video_url: videoUrl } });
    },
  };
  const params = { action, clip, modDir, name: "video", firstFrame, palette, prompt };
  return { cwd, job, params, source, png, ctx, response, calls, confirms, dependencies, run: (patch = {}, signal) =>
    runBattleVideoTool({ getSettings: () => ({}) }, ctx, { ...params, ...patch }, signal, dialog, dependencies) };
}

function useFixtureVideo(cwd, source, withAudio = false) {
  const name = withAudio ? "battle-video-audio.mp4" : "battle-video.mp4";
  copyFileSync(new URL(`./fixtures/${name}`, import.meta.url), join(cwd, source));
  return readFileSync(join(cwd, source));
}

async function verifyOutput(cwd, result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.frameSize, [80, 68]);
  assert.deepEqual(result.groundOrigin, [38, 50]);
  assert.deepEqual(result.spriteOffset, [2, -16]);
  assert.deepEqual(result.sampledFrames, [0, 6, 12, 18, 24, 29, 35, 41]);
  assert.equal(result.tailFrame, 47);
  assert.equal(result.frames.length, 8);
  assert.equal(result.fps, 8);
  assert.equal(result.playbackSeconds, 1);
  const atlas = decodePng(readFileSync(join(cwd, result.path)));
  assert.deepEqual([atlas.width, atlas.height], [640, 68]);
  assert.equal(atlas.rgba[3], 0);
  assert.deepEqual([...atlas.rgba.subarray((40 * atlas.width + 40) * 4, (40 * atlas.width + 40) * 4 + 4)], [17, 24, 39, 255]);
  const apng = readFileSync(join(cwd, result.preview));
  let offset = 8;
  const delays = [];
  while (offset < apng.length) {
    const length = apng.readUInt32BE(offset);
    if (apng.toString("ascii", offset + 4, offset + 8) === "fcTL") {
      delays.push(apng.readUInt16BE(offset + 28) / apng.readUInt16BE(offset + 30));
    }
    offset += 12 + length;
  }
  assert.deepEqual(delays, Array(8).fill(0.125));
  const { ffprobe } = await findVideoDecoder();
  const gifInfo = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-count_frames", "-show_entries",
    "stream=nb_read_frames,duration:packet=duration_time", "-of", "json", join(cwd, result.gif)]));
  assert.deepEqual(gifInfo.streams, [{ nb_read_frames: "8", duration: "1.000000" }]);
  assert.deepEqual(gifInfo.packets.map(packet => Number(packet.duration_time)),
    [0.13, 0.12, 0.13, 0.12, 0.13, 0.12, 0.13, 0.12]);
  assert(existsSync(join(cwd, result.tailCheck)));
  const receipt = JSON.parse(readFileSync(join(cwd, result.receipt), "utf8"));
  assert.equal(receipt.kind, "battle-video");
  assert.equal(receipt.atlas, result.path);
  assert.equal(receipt.raw, result.raw);
  assert.deepEqual(receipt.palette, palette);
}

test("submits one localized Ark video request, records the task before polling, and processes the saved original", async t => {
  const { cwd, job, source, png, calls, confirms, response, run } = fixture(t);
  response.video = useFixtureVideo(cwd, source);
  const result = await run();
  await verifyOutput(cwd, result);
  assert.deepEqual(confirms, [{ id: "asset.credits", provider: "ark", operation: "video", model: config.models.video }]);
  assert.deepEqual(calls.map(call => [String(call.url), call.method]), [
    [config.baseUrl + "/contents/generations/tasks", "POST"],
    [config.baseUrl + "/contents/generations/tasks/" + taskId, "GET"],
    [videoUrl, "GET"],
  ]);
  const uri = "data:image/png;base64," + png.toString("base64");
  assert.deepEqual(JSON.parse(calls[0].body), {
    model: config.models.video, resolution: "480p", duration: 4, ratio: "adaptive", generate_audio: false, watermark: false,
    content: [{ type: "text", text: prompt },
      { type: "image_url", role: "first_frame", image_url: { url: uri } },
      { type: "image_url", role: "last_frame", image_url: { url: uri } }],
  });
  assert.equal(new Headers(calls[2].headers).get("Authorization"), null);
  assert.deepEqual(readFileSync(join(cwd, result.raw)), response.video);
  const saved = readFileSync(join(cwd, job, "request.json"), "utf8");
  assert.equal(JSON.parse(saved).content[0].text, prompt);
  assert(!saved.includes(config.apiKey) && !saved.includes(videoUrl));
  assert.equal((await run()).code, "EXISTING_TASK");
  assert.equal((await run({ action: "check", firstFrame: undefined, palette: undefined })).path, result.path);
  assert.equal(calls.length, 3);
});

test("resumes a persisted task after cancellation and processes the original snapshotted first frame", async t => {
  const { cwd, source, params, calls, response, run } = fixture(t, "generate", "cast_forward");
  response.video = useFixtureVideo(cwd, source);
  const abort = new AbortController();
  response.poll = () => abort.abort();
  const cancelled = await run({}, abort.signal);
  assert.equal(cancelled.code, "CANCELLED");
  assert.equal(cancelled.taskId, taskId);
  rmSync(join(cwd, params.firstFrame));
  delete response.poll;
  const resumed = await run({ action: "check", taskId, firstFrame: undefined, palette: undefined, prompt: undefined });
  await verifyOutput(cwd, resumed);
  assert.deepEqual(calls.map(call => call.method), ["POST", "GET", "GET", "GET"]);
});

test("process and atlas check stay local and allow choosing one register from the fixed frames", async t => {
  const { cwd, source, params, calls, confirms, run } = fixture(t, "process");
  useFixtureVideo(cwd, source);
  const result = await run({ source, prompt: undefined });
  await verifyOutput(cwd, result);
  assert.equal(result.releaseRegisterFrame, undefined);
  // Selecting a cue on a finished job uses its saved frames even if the pose moved.
  rmSync(join(cwd, params.firstFrame));
  const chosen = await run({ palette: undefined, prompt: undefined, releaseRegisterFrame: 4 });
  assert.equal(chosen.ok, true);
  assert.equal(chosen.releaseRegisterFrame, 4);
  assert.equal(chosen.releaseRegister, result.frames[4]);
  for (const index of [5, 0, 7, 4]) {
    const updated = await run({ prompt: undefined, releaseRegisterFrame: index });
    assert.equal(updated.ok, true);
    assert.equal(updated.releaseRegister, result.frames[index]);
    const restored = await run({ prompt: undefined });
    assert.equal(restored.releaseRegisterFrame, index);
  }
  const atlasCheck = await run({ action: "check", source: result.path, firstFrame: undefined, prompt: undefined });
  assert.equal(atlasCheck.ok, true);
  assert.equal(atlasCheck.check.frames.length, 8);
  const recoloring = await run({ action: "check", source: result.path, palette: ["#e9e2d6"], firstFrame: undefined, prompt: undefined });
  assert.equal(recoloring.code, "CHECK_FAILED");
  assert(recoloring.check.frames.every(frame => frame.paletteMismatches > 0));
  const wrongAtlas = await run({ action: "check", source: result.frames[0], firstFrame: undefined, prompt: undefined });
  assert.equal(wrongAtlas.code, "CHECK_FAILED");
  assert.deepEqual(calls, []);
  assert.deepEqual(confirms, []);
});

test("an interrupted video confirmation is unconfirmed and leaves no paid job", async t => {
  const { cwd, ctx, job, calls, run } = fixture(t);
  const controller = new AbortController();
  ctx.ui.confirmLocalizedResult = async () => {
    controller.abort();
    return "unconfirmed";
  };
  assert.equal((await run({}, controller.signal)).code, "ARK_GENERATION_NOT_CONFIRMED");
  assert.deepEqual(calls, []);
  assert.equal(existsSync(join(cwd, job)), false);
});

test("rejects an audio stream while retaining a valid MP4 and prevents paid submission after declined consent", async t => {
  const { cwd, source, response, calls, run } = fixture(t);
  response.confirmation = "cancelled";
  assert.equal((await run()).code, "ARK_GENERATION_CANCELLED_BY_PLAYER");
  assert.deepEqual(calls, []);
  const original = useFixtureVideo(cwd, source, true);
  const failed = await run({ action: "process", source, prompt: undefined });
  assert.equal(failed.code, "VIDEO_SOURCE_HAS_AUDIO");
  assert.deepEqual(readFileSync(join(cwd, failed.raw)), original);
});

test("checks decoder availability before confirmation and keeps a possibly accepted request from being resubmitted", async t => {
  const { cwd, job, dependencies, confirms, calls, run } = fixture(t);
  dependencies.findDecoder = async () => { throw new Error("VIDEO_DECODER_REQUIRED"); };
  assert.equal((await run()).code, "VIDEO_DECODER_REQUIRED");
  assert.deepEqual(confirms, []);
  assert.deepEqual(calls, []);
  assert.equal(existsSync(join(cwd, job)), false);

  dependencies.findDecoder = async () => ({ ffmpeg: "unused", ffprobe: "unused" });
  let posts = 0;
  dependencies.fetch = async (_url, { method }) => {
    assert.equal(method, "POST");
    posts++;
    throw new Error("Connection lost after the request was sent.");
  };
  const failed = await run();
  assert.equal(failed.code, "VIDEO_SUBMIT_UNCERTAIN");
  assert(existsSync(join(cwd, failed.request)));
  assert.equal((await run()).code, "OUTPUT_EXISTS");
  assert.equal((await run({ action: "check" })).code, "VIDEO_TASK_ID_MISSING");
  assert.equal(posts, 1);
});

test("uses the saved route for a pending task and rejects a different route without requesting it", async t => {
  const { dependencies, calls, response, run } = fixture(t);
  dependencies.findDecoder = async () => ({ ffmpeg: "unused", ffprobe: "unused" });
  dependencies.pollMs = 5;
  dependencies.pollTimeoutMs = 25;
  response.status = "running";
  const waiting = await run();
  assert.equal(waiting.code, "VIDEO_TASK_PENDING");
  assert.equal(waiting.taskId, taskId);
  assert(calls.some(call => call.method === "GET"));
  const requests = calls.length;
  dependencies.getConfig = () => ({ ...config, billing: "payg", baseUrl: config.baseUrl.replace("/plan", "") });
  const mismatch = await run({ action: "check" });
  assert.equal(mismatch.code, "TASK_REGION_MISMATCH");
  assert.equal(calls.length, requests);
});

test("a one-frame gold slash survives at one pixel thick and the saved atlas passes the base palette check", async t => {
  const { cwd, source, params, run } = fixture(t, "process");
  // The 240x204 fixture adds a 60x3 gold stroke to source frame 24 only.
  copyFileSync(new URL("./fixtures/battle-video-flash.mp4", import.meta.url), join(cwd, source));
  const result = await run({ source, prompt: undefined });
  assert.equal(result.ok, true, result.code);
  const gold = result.frames.map(file => {
    const { rgba } = decodePng(readFileSync(join(cwd, file)));
    let count = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i+3] && rgba[i] > 220 && rgba[i+1] > 150 && rgba[i+2] < 80) count++;
    }
    return count;
  });
  assert.deepEqual(gold, [0, 0, 0, 0, 20, 0, 0, 0]);
  assert.deepEqual(result.palette, params.palette);
  assert.equal(result.addedColors.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, result.receipt))).addedColors, result.addedColors);
  const checked = await run({ action: "check", source: result.path, firstFrame: undefined, prompt: undefined });
  assert.equal(checked.ok, true);
  const resumed = await run({ source, prompt: undefined, releaseRegisterFrame: 4 });
  assert.deepEqual(resumed.addedColors, result.addedColors);
});

test("the first sample can introduce a flash and the clip adds at most four distinct colors", async () => {
  const { clipColors } = await import("../.pi/lib/battle-clip-colors.ts");
  const blank = { width: 160, height: 24, rgba: Buffer.alloc(160 * 24 * 4) };
  const flash = { ...blank, rgba: Buffer.from(blank.rgba) };
  const colors = ["#ffc524", "#1ac8fd", "#00ff00", "#f01010", "#f09948"];
  for (const [index, hex] of colors.entries()) {
    const pixel = Buffer.from(hex.slice(1) + "ff", "hex");
    for (let y = 1; y < 23; y++) {
      const start = 4 * (y * blank.width + index * 30);
      flash.rgba.fill(pixel, start, start + 4 * (27 - index));
    }
  }
  assert.deepEqual(clipColors(blank, [flash, ...Array(7).fill(blank)], palette), colors.slice(0, 4));
  assert.deepEqual(clipColors(blank, Array(8).fill(flash), palette), []);
});
