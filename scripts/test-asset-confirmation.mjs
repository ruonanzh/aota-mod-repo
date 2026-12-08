import assert from "node:assert/strict";
import test from "node:test";
import { askAssetPermissionResult } from "../.pi/lib/tripo.ts";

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
      supportedAssetCreditsProviders: ["tripo", "meshy", "ark"],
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

test("boolean confirmation handles older desktops and unadvertised providers", async () => {
  const target = { provider: "ark", operation: "image" };
  for (const [providers, hasLocalized, allow] of [
    [undefined, true, false],
    [["tripo", "meshy"], true, true],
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
    { provider: "tripo", operation: "image" },
    { provider: "tripo", operation: "model" },
    { provider: "meshy", operation: "image" },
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
