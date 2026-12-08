import assert from "node:assert/strict";
import test from "node:test";
import { readDownloadBody } from "../.pi/lib/download-body.ts";

test("downloads up to the byte limit", async () => {
  const response = new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Length": "3" } });
  assert.deepEqual(await readDownloadBody(response, 3), Buffer.from([1, 2, 3]));
});

test("cancels streams that exceed the declared or measured byte limit", async () => {
  for (const headers of [{ "Content-Length": "5" }, {}]) {
    let cancelled = false;
    const response = new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.enqueue(new Uint8Array([4, 5]));
      },
      cancel() { cancelled = true; },
    }), { headers });
    await assert.rejects(readDownloadBody(response, 4), /BAD_DOWNLOAD/);
    assert.equal(cancelled, true);
  }
});
