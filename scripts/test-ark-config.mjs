import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const sdkFile = resolve(import.meta.dirname, "../../pi-desktop/node_modules/@earendil-works/pi-coding-agent/dist/index.js");
const skip = existsSync(sdkFile) ? false : "Install the sibling pi-desktop dependencies for the credential check.";
const config = async () => {
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(
        specifier === "@earendil-works/pi-coding-agent" ? pathToFileURL(sdkFile).href : specifier,
        context,
      );
    },
  });
  try {
    return (await import("../.pi/lib/ark.ts")).getArkConfig;
  } finally {
    hook.deregister();
  }
};

const key = (value) => ({ type: "api_key", key: value });
const source = (settings) => ({ getSettings: () => settings });

function credentials(t, values) {
  const dir = mkdtempSync(join(tmpdir(), "aota-ark-config-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "auth.json");
  writeFileSync(path, JSON.stringify(values));
  return path;
}

test("prefers the selected Agent Plan credential and uses the matching model IDs", { skip }, async (t) => {
  const getArkConfig = await config();
  const path = credentials(t, {
    "ark-agent-plan-cn": key("plan-cn"),
    "ark-agent-plan-global": key("plan-global"),
    "ark-cn": key("payg-cn"),
    "ark-global": key("payg-global"),
  });
  for (const row of [
    ["cn", "https://ark.cn-beijing.volces.com", "doubao-seedream-5.5", "doubao-seedance-2.5-flash"],
    ["global", "https://ark.ap-southeast.bytepluses.com", "dola-seedream-5.5", "dreamina-seedance-2.5-flash"],
  ]) {
    const [region, site, image, video] = row;
    assert.deepEqual(getArkConfig(source({
      "ark-agent-plan": { region, confirmBeforeUse: false },
      ark: { region: region === "cn" ? "global" : "cn" },
    }), path), {
      billing: "agent-plan", region, confirmBeforeUse: false,
      baseUrl: site + "/api/plan/v3", apiKey: "plan-" + region, models: { image, video },
    });
  }
});

test("falls back to the selected pay-as-you-go region when the selected Plan key is absent", { skip }, async (t) => {
  const getArkConfig = await config();
  const path = credentials(t, {
    "ark-agent-plan-global": key("plan-global"),
    "ark-agent-plan-cn": key("  "),
    "ark-cn": key("payg-cn"),
    "ark-global": key("payg-global"),
  });
  for (const row of [
    ["cn", "https://ark.cn-beijing.volces.com", "doubao-seedream-5-5-261028", "doubao-seedance-2-5-flash-261115"],
    ["global", "https://ark.ap-southeast.bytepluses.com", "dola-seedream-5-5-261028", "dreamina-seedance-2-5-flash-261115"],
  ]) {
    const [region, site, image, video] = row;
    assert.deepEqual(getArkConfig(source({ ark: { region } }), path), {
      billing: "payg", region, confirmBeforeUse: true,
      baseUrl: site + "/api/v3", apiKey: "payg-" + region, models: { image, video },
    });
  }
});

test("requires a locally stored API key for the selected sites", { skip }, async (t) => {
  const getArkConfig = await config();
  const path = credentials(t, {
    "ark-agent-plan-cn": { type: "oauth", access: "not-an-api-key" },
    "ark-global": key("payg-global"),
  });
  assert.throws(() => getArkConfig(source({}), path), /ARK_KEY_REQUIRED/);
  assert.throws(() => getArkConfig(source({ "ark-agent-plan": { region: "invalid" } }), path), /ARK_CONFIG_INVALID/);
});

test("reads the active Pi agent directory by default and sees credential changes", { skip }, async (t) => {
  const getArkConfig = await config();
  const path = credentials(t, { "ark-cn": key("payg-cn") });
  const original = process.env.PI_CODING_AGENT_DIR;
  t.after(() => {
    if (original === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = original;
  });
  process.env.PI_CODING_AGENT_DIR = dirname(path);
  const pi = source({});
  assert.equal(getArkConfig(pi).billing, "payg");
  writeFileSync(path, JSON.stringify({ "ark-agent-plan-cn": key("plan-cn") }));
  const plan = getArkConfig(pi);
  assert.equal(plan.billing, "agent-plan");
  assert.equal(plan.apiKey, "plan-cn");
});
