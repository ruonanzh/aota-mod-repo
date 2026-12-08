import assert from "node:assert/strict";
import test from "node:test";
import { getMeshyConfig, getMeshySettings } from "../.pi/lib/meshy.ts";
import { requestMeshyImage } from "../.pi/lib/meshy-image.ts";

const CN = "https://api.meshy.cn/openapi/v2";
const GLOBAL = "https://api.meshy.ai/openapi/v2";
const taskId = "fixture-123";
const cdn = "https://cdn.example.test/art.png";
const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const errorCode = (code) => ({ code });

function fixture(fetchImpl, options = {}) {
  return requestMeshyImage({
    baseUrl: CN,
    apiKey: "msy_fixture",
    taskId,
    recordTask: async () => {},
    fetchImpl,
    pollMs: 0,
    ...options,
  });
}

function success(url = cdn) {
  return Response.json({ id: taskId, status: "SUCCEEDED", output: { image_urls: [url] } });
}

test("reads Meshy settings and the selected region's desktop credential", async () => {
  const providers = [];
  const ctx = { modelRegistry: { getApiKeyForProvider: async (provider) => {
    providers.push(provider);
    return " msy_fixture ";
  } } };
  const pi = (settings) => ({ getSettings: () => settings });
  assert.deepEqual(getMeshySettings(pi({ tripo: { region: "global", confirmBeforeUse: false } })),
    { region: "cn", confirmBeforeUse: true });
  assert.deepEqual(await getMeshyConfig(pi({}), ctx), {
    baseUrl: CN, apiKey: "msy_fixture", region: "cn", confirmBeforeUse: true,
  });
  assert.deepEqual(await getMeshyConfig(pi({ meshy: { region: "global", confirmBeforeUse: false } }), ctx), {
    baseUrl: GLOBAL, apiKey: "msy_fixture", region: "global", confirmBeforeUse: false,
  });
  assert.deepEqual(providers, ["meshy-cn", "meshy-global"]);
  assert.throws(() => getMeshySettings(pi({ meshy: { region: "eu" } })), /MESHY_CONFIG_INVALID/);
  await assert.rejects(getMeshyConfig(pi({}), {
    modelRegistry: { getApiKeyForProvider: async () => "" },
  }), /MESHY_KEY_REQUIRED/);
});

test("retrieves a Meshy task after saving its ID and never sends an image request", async () => {
  const requests = [];
  const result = await fixture(async (url, init) => {
    assert.equal(init.method ?? "GET", "GET");
    requests.push(url);
    const auth = new Headers(init.headers).get("Authorization");
    if (url === GLOBAL + "/tasks/" + taskId) {
      assert.equal(auth, "Bearer msy_fixture");
      return requests.length === 2 ? Response.json({ id: taskId, status: "IN_PROGRESS" }) : success();
    }
    assert.equal(url, cdn);
    assert.equal(auth, null);
    return new Response(image);
  }, {
    baseUrl: GLOBAL,
    recordTask: async id => {
      assert.equal(id, taskId);
      await new Promise(resolve => setImmediate(resolve));
      requests.push("receipt");
    },
  });
  assert.deepEqual(result, image);
  assert.deepEqual(requests, ["receipt", GLOBAL + "/tasks/" + taskId, GLOBAL + "/tasks/" + taskId, cdn]);
});

test("rejects a missing or invalid task ID and refuses API redirects", async () => {
  const noRequest = async () => assert.fail("unsafe URL was requested");
  await assert.rejects(fixture(noRequest, { baseUrl: "https://api.meshy.cn.attacker.example/openapi/v2" }), errorCode("MESHY_CONFIG_INVALID"));
  await assert.rejects(fixture(noRequest, { taskId: undefined }), errorCode("INVALID_TASK_ID"));
  await assert.rejects(fixture(noRequest, { taskId: "../some-path" }), errorCode("INVALID_TASK_ID"));
  await assert.rejects(fixture(async (url, init) => {
    assert.equal(url, CN + "/tasks/" + taskId);
    assert.equal(init.redirect, "error");
    return new Response(null, { status: 302, headers: { Location: "https://other.example.test/redirect" } });
  }), errorCode("MESHY_API_ERROR"));
});

test("a downloaded image may redirect only over HTTPS, without the API key", async () => {
  const final = "https://another-cdn.example.test/final.png";
  for (const location of [final, "http://another-cdn.example.test/final.png"]) {
    const downloads = [];
    const request = fixture(async (url, init) => {
      if (url === CN + "/tasks/" + taskId) return success();
      assert.equal(init.redirect, "manual");
      assert.equal(new Headers(init.headers).get("Authorization"), null);
      downloads.push(url);
      return url === cdn ? Response.redirect(location) : new Response(image);
    }, { taskId });
    if (location === final) {
      assert.deepEqual(await request, image);
      assert.deepEqual(downloads, [cdn, final]);
    } else {
      await assert.rejects(request, errorCode("BAD_DOWNLOAD"));
      assert.deepEqual(downloads, [cdn]);
    }
  }
});

test("rejects oversized downloads before reading a declared size or when streaming across the cap", async () => {
  for (const mode of ["declared", "streamed"]) {
    let readerCancelled = false;
    const response = new Response(new ReadableStream({
      start(controller) { if (mode === "streamed") controller.enqueue(image); },
      cancel() { readerCancelled = true; },
    }), mode === "declared" ? { headers: { "Content-Length": String(image.byteLength) } } : {});
    await assert.rejects(fixture(async (url) => url === cdn ? response : success(), {
      taskId, maxDownloadBytes: 4,
    }), errorCode("BAD_DOWNLOAD"));
    assert.equal(readerCancelled, true);
  }
});

test("a caller timeout cancels a streaming image download and leaves the existing receipt", async () => {
  const controller = new AbortController();
  let receipt;
  await assert.rejects(fixture(async (url, init) => {
    if (url !== cdn) return success();
    assert.equal(receipt, taskId);
    return new Response(new ReadableStream({
      start(stream) {
        init.signal.addEventListener("abort", () => stream.error(init.signal.reason), { once: true });
        controller.abort(new DOMException("Caller budget expired", "TimeoutError"));
      },
    }));
  }, { taskId, signal: controller.signal, recordTask: async (id) => { receipt = id; } }), errorCode("CANCELLED"));
});

test("stops on unsuccessful and malformed task responses without attempting downloads", async () => {
  for (const [status, code] of [["FAILED", "TASK_FAILED"], ["CANCELED", "TASK_FAILED"], [undefined, "BAD_RESPONSE"]]) {
    await assert.rejects(fixture(async (url) => {
      assert.equal(url, CN + "/tasks/" + taskId);
      return Response.json({ id: taskId, status });
    }, { taskId }), errorCode(code));
  }
  const remoteError = await fixture(async () => Response.json({ message: "msy_fixture confidential request data" }, { status: 429 }),
    { taskId }).catch((error) => error);
  assert.equal(remoteError.code, "MESHY_RATE_LIMIT");
  assert.doesNotMatch(remoteError.message, /msy_fixture|confidential/);
});
