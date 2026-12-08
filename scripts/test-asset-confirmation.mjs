import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { askAssetPermissionResult } from "../.pi/lib/asset-confirmation.ts";
import { useDesktopUiState } from "./fixtures/desktop-ui-state.mjs";

const dialog = { title: "Fallback title", message: "Fallback message" };
const settings = { confirmBeforeUse: true };

test("uses the advertised provider and forwards optional model, purpose and cost to Pi Desktop", async () => {
  const target = {
    provider: "ark",
    operation: "video",
    model: "Seedance 2.5",
    purpose: "生成裁缝的攻击动画",
    cost: { amount: 120, unit: "AFP", estimated: true },
  };
  const ctx = {
    hasUI: true,
    ui: {
      supportedAssetCreditsProviders: ["ark"],
      confirm: () => assert.fail("The supported provider must use the localized dialog."),
      confirmLocalizedResult: async (title, message, payload, options) => {
        assert.equal(title, dialog.title);
        assert.equal(message, dialog.message);
        assert.deepEqual(payload, { id: "asset.credits", ...target });
        assert.equal(options.timeout, 120_000);
        return "cancelled";
      },
    },
  };
  assert.equal(await askAssetPermissionResult(ctx, settings, dialog, target), "cancelled");
});

test("reads the saved desktop language on each confirmation and sends a single purpose", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "aota-purpose-language-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const state = useDesktopUiState(t, cwd);
  const purposeByLanguage = {
    "en-US": "Generate a champion move icon",
    "zh-CN": "生成勇士行动图标",
    "zh-TW": "產生勇士行動圖示",
  };
  const target = { provider: "ark", operation: "image" };
  const payloads = [];
  const ctx = { hasUI: true, ui: {
    supportedAssetCreditsProviders: ["ark"],
    confirmLocalizedResult: async (_title, _message, payload) => { payloads.push(payload); return "cancelled"; },
  } };
  const confirm = () => askAssetPermissionResult(ctx, settings, { ...dialog, purposeByLanguage }, target);
  const expected = [
    [undefined, "en-US"],
    ['{"language":"zh-CN"}', "zh-CN"],
    ['{"language":"zh-TW"}', "zh-TW"],
    ['{"language":"en-US"}', "en-US"],
    ['{"language":"fr-FR"}', "en-US"],
    ["{}", "en-US"],
    ['{"language":', "en-US"],
  ];
  for (const [savedState, language] of expected) {
    if (savedState !== undefined) writeFileSync(state, savedState);
    assert.equal(await confirm(), "cancelled");
    assert.deepEqual(payloads.pop(), { id: "asset.credits", ...target, purpose: purposeByLanguage[language] });
  }
  writeFileSync(state, '{"language":"zh-CN"}');
  delete process.env.PI_DESKTOP_USER_DATA;
  assert.equal(await confirm(), "cancelled");
  assert.deepEqual(payloads.pop(), { id: "asset.credits", ...target, purpose: purposeByLanguage["en-US"] });
});

test("boolean confirmation handles older desktops and unadvertised providers", async () => {
  const target = { provider: "ark", operation: "image" };
  for (const [providers, hasLocalized, allow] of [
    [undefined, true, false],
    [[], true, true],
    [["ark"], false, false],
  ]) {
    let count = 0;
    const ctx = { hasUI: true, ui: {
      supportedAssetCreditsProviders: providers,
      supportsArkCreditsConfirmation: true,
      confirmLocalizedResult: hasLocalized ? () => assert.fail("Use the boolean fallback.") : undefined,
      confirm: async (title, message, options) => {
        count++;
        assert.equal(title, dialog.title);
        assert.equal(message, dialog.message);
        assert.equal(options.timeout, 120_000);
        return allow;
      },
    } };
    assert.equal(await askAssetPermissionResult(ctx, settings, dialog, target), allow ? "confirmed" : "unconfirmed");
    assert.equal(count, 1);
  }
});

test("passes the selected operation and retains a localized timeout without optional fields", async () => {
  for (const target of [
    { provider: "ark", operation: "image" },
    { provider: "ark", operation: "video" },
  ]) {
    const ctx = { hasUI: true, ui: {
      supportedAssetCreditsProviders: [target.provider],
      confirm: () => assert.fail("Use the localized confirmation."),
      confirmLocalizedResult: async (_title, _message, payload) => {
        assert.deepEqual(payload, { id: "asset.credits", ...target });
        return "unconfirmed";
      },
    } };
    assert.equal(await askAssetPermissionResult(ctx, settings, dialog, target), "unconfirmed");
  }
});

test("aborting either signal invalidates a stale confirmation, and headless mode never opens a dialog", async () => {
  const target = { provider: "ark", operation: "image" };
  for (const abortContext of [true, false]) {
    const context = new AbortController();
    const tool = new AbortController();
    const ctx = { hasUI: true, signal: context.signal, ui: {
      supportedAssetCreditsProviders: ["ark"],
      confirm: () => assert.fail("Use the localized confirmation."),
      confirmLocalizedResult: async (_title, _message, _payload, { signal }) => {
        (abortContext ? context : tool).abort();
        assert.equal(signal.aborted, true);
        return "confirmed";
      },
    } };
    assert.equal(await askAssetPermissionResult(ctx, settings, { ...dialog, signal: tool.signal }, target), "unconfirmed");
  }
  const headless = { hasUI: false, ui: { confirm: () => assert.fail("Do not open a dialog.") } };
  assert.equal(await askAssetPermissionResult(headless, settings, dialog, target), "unconfirmed");
  assert.equal(await askAssetPermissionResult(headless, { confirmBeforeUse: false }, dialog, target), "confirmed");
});

test("an explicit cancellation remains distinct when the session closes at the same time", async () => {
  const controller = new AbortController();
  const ctx = { hasUI: true, signal: controller.signal, ui: {
    supportedAssetCreditsProviders: ["ark"],
    confirm: () => assert.fail("Use the localized confirmation."),
    confirmLocalizedResult: async () => {
      controller.abort();
      return "cancelled";
    },
  } };
  const target = { provider: "ark", operation: "image" };
  assert.equal(await askAssetPermissionResult(ctx, settings, dialog, target), "cancelled");
});
