import assert from "node:assert/strict";
import test from "node:test";
import { askMeshyPermission, getMeshyConfig, getMeshySettings } from "../.pi/lib/meshy.ts";
import { requestMeshyImage } from "../.pi/lib/meshy-image.ts";

const CN = "https://api.meshy.cn/openapi/v2";
const GLOBAL = "https://api.meshy.ai/openapi/v2";
const taskId = "fixture-123";
const cdn = "https://cdn.example.test/art.png";
const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const approvedText = { title: "Fixture title", message: "Fixture message" };
const errorCode = (code) => ({ code });

function fixture(fetchImpl, options = {}) {
  return requestMeshyImage({
    baseUrl: CN,
    apiKey: "msy_fixture",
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

test("uses existing credit confirmation rules and respects cancellation in the dialog", async () => {
  const controller = new AbortController();
  const settings = { confirmBeforeUse: true };
  const ui = { confirm: async () => { assert.fail("headless ask opened a dialog"); } };
  assert.equal(await askMeshyPermission({ hasUI: false, ui }, settings, approvedText), false);
  assert.equal(await askMeshyPermission({ hasUI: false, ui }, { confirmBeforeUse: false }, approvedText), true);
  let confirms = 0;
  assert.equal(await askMeshyPermission({ hasUI: true, ui: { confirm: async (title, message, options) => {
    confirms++;
    assert.equal(title, approvedText.title);
    assert.equal(message, approvedText.message);
    controller.abort();
    assert.equal(options.signal.aborted, true);
    return true;
  } } }, settings, { ...approvedText, signal: controller.signal }), false);
  assert.equal(confirms, 1);
});

test("sends Meshy image consent through the structured desktop confirmation", async () => {
  const requests = [];
  const ctx = { hasUI: true, ui: {
    supportsAssetCreditsConfirmation: true,
    confirm: async () => assert.fail("Desktop should use structured confirmation"),
    confirmLocalized: async (title, message, localization) => {
      requests.push({ title, message, localization });
      return false;
    },
  } };
  assert.equal(await askMeshyPermission(ctx, { confirmBeforeUse: true }, approvedText), false);
  assert.deepEqual(requests, [{
    ...approvedText,
    localization: { id: "asset.credits", provider: "meshy", operation: "image" },
  }]);
});

test("submits exact v2 requests and awaits the task receipt before polling", async () => {
  for (const refs of [[], ["https://content.example.test/ref.png", "data:image/png;base64,YQ=="]]) {
    const requests = [];
    const result = await fixture(async (url, init) => {
      requests.push(url);
      const auth = new Headers(init.headers).get("Authorization");
      if (init.method === "POST") {
        assert.equal(url, GLOBAL + (refs.length ? "/image-to-image" : "/text-to-image"));
        assert.equal(auth, "Bearer msy_fixture");
        assert.deepEqual(JSON.parse(init.body), {
          ai_model: "gpt-image-2-6-sunburst", prompt: "A sample icon",
          aspect_ratio: "3:2", background: "opaque",
          ...(refs.length ? { reference_image_urls: refs } : {}),
        });
        return Response.json({ id: taskId, status: "PENDING" }, { status: 202 });
      }
      if (url === GLOBAL + "/tasks/" + taskId) {
        assert.equal(auth, "Bearer msy_fixture");
        assert.equal(requests[1], "receipt");
        return requests.length === 3 ? Response.json({ id: taskId, status: "IN_PROGRESS" }) : success();
      }
      assert.equal(url, cdn);
      assert.equal(auth, null);
      return new Response(image);
    }, {
      baseUrl: GLOBAL,
      prompt: "A sample icon", refs, aspectRatio: "3:2", background: "opaque",
      recordTask: async (id) => {
        assert.equal(id, taskId);
        await new Promise((resolve) => setImmediate(resolve));
        requests.push("receipt");
      },
    });
    assert.deepEqual(result, image);
    assert.equal(requests.length, 5);
  }
});

test("retains a Location receipt after cancellation and resumes by ID without another POST", async () => {
  const controller = new AbortController();
  let receipts = 0;
  const recordTask = async (id) => { assert.equal(id, taskId); receipts++; };
  let submits = 0;
  const fetchImpl = async (url, init) => {
    if (init.method === "POST") {
      submits++;
      controller.abort();
      return new Response(null, { status: 202, headers: { Location: "/openapi/v2/tasks/" + taskId } });
    }
    assert.equal(receipts, 2);
    return url === cdn ? new Response(image) : success();
  };

  await assert.rejects(fixture(fetchImpl, { prompt: "A sample icon", signal: controller.signal, recordTask }), errorCode("CANCELLED"));
  assert.equal(receipts, 1);
  assert.deepEqual(await fixture(fetchImpl, { taskId, recordTask }), image);
  assert.equal(submits, 1);
});

test("persists the receipt before waiting for Retry-After and cancels without polling", async () => {
  const controller = new AbortController();
  const requests = [];
  await assert.rejects(fixture(async (url) => {
    requests.push(url);
    return Response.json({ id: taskId }, { status: 202, headers: { "Retry-After": "10" } });
  }, {
    prompt: "A sample icon", signal: controller.signal,
    recordTask: async (id) => {
      assert.equal(id, taskId);
      setImmediate(() => controller.abort());
    },
  }), errorCode("CANCELLED"));
  assert.deepEqual(requests, [CN + "/text-to-image"]);
});

test("rejects an untrusted API base, redirect or task Location without sending credentials elsewhere", async () => {
  const noRequest = async () => { assert.fail("unsafe URL was requested"); };
  await assert.rejects(fixture(noRequest, {
    baseUrl: "https://api.meshy.cn.attacker.example/openapi/v2", taskId,
  }), errorCode("MESHY_CONFIG_INVALID"));
  await assert.rejects(fixture(noRequest, { taskId: "../some-path" }), errorCode("INVALID_TASK_ID"));
  await assert.rejects(fixture(async (url, init) => {
    assert.equal(url, CN + "/text-to-image");
    assert.equal(init.redirect, "error");
    return new Response(null, { status: 302, headers: { Location: "https://other.example.test/redirect" } });
  }, { prompt: "A sample icon" }), errorCode("MESHY_API_ERROR"));
  await assert.rejects(fixture(async (url) => {
    assert.equal(url, CN + "/text-to-image");
    return Response.json({}, { status: 202, headers: { Location: "https://other.example.test/openapi/v2/tasks/" + taskId } });
  }, { prompt: "A sample icon" }), errorCode("NO_TASK_ID"));
});

test("a cross-origin Location cannot override the body task ID", async () => {
  const requests = [];
  await fixture(async (url) => {
    requests.push(url);
    if (url === CN + "/text-to-image")
      return Response.json({ id: taskId }, { status: 202, headers: { Location: "https://other.example.test/openapi/v2/tasks/other" } });
    return url === cdn ? new Response(image) : success();
  }, { prompt: "A sample icon" });
  assert.deepEqual(requests, [CN + "/text-to-image", CN + "/tasks/" + taskId, cdn]);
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
