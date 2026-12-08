import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import register from "../.pi/extensions/generate-2d-asset.ts";
import { encodePng } from "../.pi/lib/art-png.ts";
import { useArkImageCredential } from "./fixtures/ark-image.mjs";
import { useDesktopUiState } from "./fixtures/desktop-ui-state.mjs";

test("the registered battle video entry rejects incompatible clips and page options before using a provider", async () => {
  let tool;
  register({ registerTool(value) { tool = value; } });
  const call = patch => tool.execute("video", { type: "battle_video", action: "generate", ...patch }, undefined, undefined, {});
  await assert.rejects(call({ clip: "dash_forward" }), /INVALID_BATTLE_VIDEO_CLIP/);
  await assert.rejects(call({ clip: "idle_forward", page: 0 }), /INVALID_BATTLE_VIDEO_OPTIONS/);
  await assert.rejects(call({ clip: "idle_forward", releaseRegisterFrame: 0 }), /INVALID_BATTLE_VIDEO_OPTIONS/);
  await assert.rejects(call({ clip: "release_forward", releaseRegisterFrame: 8 }), /INVALID_BATTLE_VIDEO_OPTIONS/);
  for (const releaseRegisterFrame of [-1, 1.5, 8]) {
    await assert.rejects(
      call({ action: "process", clip: "release_forward", releaseRegisterFrame }),
      /INVALID_BATTLE_VIDEO_OPTIONS/,
    );
  }
});

test("the registered battle video sends its localized purpose without submitting a cancelled request", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "aota-battle-purpose-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const modDir = "your_mods/sample";
  const firstFrame = `${modDir}/approved.png`;
  mkdirSync(join(cwd, modDir), { recursive: true });
  const width = 1200, height = 1020;
  const rgba = Buffer.alloc(width * height * 4).fill(Buffer.from([255, 0, 255, 255]));
  for (let y = 480; y < 750; y++) {
    rgba.fill(Buffer.from([17, 24, 39, 255]), (y * width + 480) * 4, (y * width + 660) * 4);
  }
  writeFileSync(join(cwd, firstFrame), encodePng({ width, height, rgba }));
  useArkImageCredential(t, cwd);
  writeFileSync(useDesktopUiState(t, cwd), '{"language":"zh-TW"}');
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("A cancelled generation must not fetch."));

  let tool;
  register({ registerTool(value) { tool = value; }, getSettings: () => ({}) });
  const payloads = [];
  const ctx = {
    cwd, hasUI: true,
    sessionManager: { getEntries: () => [{ type: "custom", customType: "mod", data: { modPath: join(cwd, modDir) } }] },
    ui: {
      supportedAssetCreditsProviders: ["ark"],
      confirmLocalizedResult: async (_title, _message, payload) => { payloads.push(payload); return "cancelled"; },
    },
  };
  const result = await tool.execute("battle-purpose", {
    action: "generate", type: "battle_video", clip: "idle_forward", modDir, name: "pose",
    firstFrame, palette: ["#111827", "#e9e2d6"], prompt: "Use the approved style.",
  }, undefined, undefined, ctx);
  assert.equal(result.details.code, "ARK_GENERATION_CANCELLED_BY_PLAYER");
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(payloads, [{
    id: "asset.credits", provider: "ark", operation: "video", model: "doubao-seedance-2.5-flash",
    purpose: "產生戰鬥動畫影片",
  }]);
});
