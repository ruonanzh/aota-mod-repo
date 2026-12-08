import assert from "node:assert/strict";
import test from "node:test";
import register from "../.pi/extensions/generate-2d-asset.ts";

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
