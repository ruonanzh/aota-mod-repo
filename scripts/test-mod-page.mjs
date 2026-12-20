import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const manifest = JSON.parse(read("editors/aota_mod_page/.editor.tool.json"));
assert.equal(manifest.apiVersion, 1);
assert.equal(manifest.id, "aota_mod_page");
assert.equal(manifest.name, "Attack of the Astrals mod page");
assert.equal(manifest.mode, "edit");
assert.equal(manifest.entry, "index.html");
assert.deepEqual(manifest.match, ["your_mods/*/**.modpage.html"]);

const editor = read("editors/aota_mod_page/editor.js");
assert.ok(editor.includes('pagePath = typeof data.file?.path === "string"'));
assert.ok(editor.includes("`/page-annotated ${JSON.stringify(pagePath)}`"));
assert.ok(editor.includes("已发送给 agent。它会读取反馈，再决定修改什么。"));

const prompt = read(".pi/prompts/page-annotated.md");
assert.ok(prompt.includes("Attack of the Astrals mod page"));
assert.ok(prompt.includes("${1:-not supplied}"));
const feedbackSection = "Read feedback and revise";
assert.ok(prompt.includes(feedbackSection));
assert.ok(prompt.includes("`mod-page`"));

const pageSkill = read(".pi/skills/mod-page/SKILL.md");
assert.ok(pageSkill.includes(`## ${feedbackSection}`));
assert.ok(pageSkill.includes("exactly one candidate"));
assert.ok(pageSkill.includes("the proposal, mod, or explanation"));
assert.ok(pageSkill.includes("Champion design pages"));
assert.ok(pageSkill.includes("without a writable bound mod directory summarizes in text"));

const index = read("editors/aota_mod_page/index.html");
assert.ok(index.includes("<title>Attack of the Astrals mod page</title>"));
assert.ok(read("editors/aota_mod_page/editor.css").includes("Attack of the Astrals mod-page editor"));
for (const text of ["刷新", "发送给 Agent", "批注", "替换"]) {
  assert.ok(index.includes(text), `editor index contains Chinese control: ${text}`);
}
for (const text of ["条批注", "正在发送…", "已重新载入", "选中文字后可以标批注"]) {
  assert.ok(editor.includes(text), `editor contains Chinese status: ${text}`);
}
console.log("PASS: mod-page editor, path-specific feedback and Chinese UI contract");


// The editor's normal serializer must keep player text inside its JSON block.
const noop = () => {};
const feedbackApi = runInNewContext(editor + "\n;({ readBlock, withBlock })", {
  document: { getElementById: () => ({ addEventListener: noop }), addEventListener: noop },
  window: { addEventListener: noop },
  setTimeout,
});
const note = "Markup example: </script> and <b>";
const saved = feedbackApi.withBlock("<body></body>", [{ note }], { note });
assert.equal(feedbackApi.readBlock(saved).controls.note, note);
assert.equal(feedbackApi.readBlock(saved).comments[0].note, note);
assert.equal(feedbackApi.withBlock(saved, [], {}).trim(), "<body></body>");

function pageHarness(filePath = "/workspace/your_mods/demo/.preview/review.modpage.html") {
  const sent = [];
  const listeners = new Map();
  const nodes = new Map();
  let images = [];
  let control;
  function image(src) {
    return {
      src,
      isConnected: false,
      getAttribute: () => src,
      removeAttribute(name) { delete this[name]; },
      replaceWith(element) { this.failure = element.textContent; },
      addEventListener(type, fn) { this[type] = fn; },
      cloneNode: () => image(src),
    };
  }
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, {
      addEventListener(type, fn) { listeners.set(`${id}:${type}`, fn); },
    });
    return nodes.get(id);
  }
  Object.assign(node("page"), {
    replaceChildren() {
      for (const element of images) element.isConnected = false;
      images = [];
    },
    append(...elements) {
      for (const element of elements) {
        element.isConnected = true;
        images.push(element);
      }
    },
    querySelectorAll: (selector) => selector.startsWith("input") ? [control] : [],
  });
  const api = runInNewContext(editor + "\n;({ withBlock, readBlock, addComment })", {
    document: {
      getElementById: node, addEventListener: noop, body: { dataset: {} },
      createElement: () => ({ setAttribute: noop }),
      createTreeWalker: () => ({ nextNode: () => null }),
    },
    NodeFilter: { SHOW_TEXT: 4 },
    DOMParser: class {
      parseFromString(source) {
        const elements = Array.from(source.matchAll(/<img src="([^"]+)">/g), ([, src]) => image(src));
        control = { value: "", getAttribute: () => "choice" };
        return {
          querySelector: () => null,
          querySelectorAll: () => [],
          head: { querySelectorAll: () => [] },
          body: { childNodes: elements, querySelectorAll: () => elements },
        };
      }
    },
    window: {
      addEventListener: (type, fn) => listeners.set(type, fn),
      parent: { postMessage: (message) => sent.push(message) },
    },
    setTimeout,
  });
  const message = (data) => listeners.get("message")({ data });
  const reply = (request, data, revision = "html-revision", options = {}) => message({
    type: "editor:fileContent", requestId: request.requestId, data, revision, ...options,
  });
  const click = (id) => listeners.get(`${id}:click`)();
  message({ type: "editor:init", writable: true, language: "en-US", file: { path: filePath } });
  return { api, sent, node, message, reply, click, images: () => images, control: () => control };
}

const imageReply = { encoding: "base64", mime: "image/png" };
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("same-directory PNGs are read once and saved feedback retains the original image sources", async () => {
  const f = pageHarness();
  const body = '<body><img src="preview.png"><img src="./preview.png"><img src="data:image/png;base64,AAAA"></body>';
  const initial = f.api.withBlock(body, [], { choice: "saved choice" });
  f.reply(f.sent[0], initial);
  assert.deepEqual(f.sent.slice(1).map((request) => request.path), [".preview/preview.png"]);
  assert.equal(f.control().value, "saved choice");
  f.control().value = "draft choice";
  f.api.addComment("comment", "", "draft remark");
  f.reply(f.sent[1], "AQ==", "png-revision", imageReply);
  await flush();
  assert.equal(f.control().value, "draft choice");
  assert.equal(f.node("count").textContent, "1 条批注");
  assert.deepEqual(f.images().map((image) => image.src), [
    "data:image/png;base64,AQ==", "data:image/png;base64,AQ==", "data:image/png;base64,AAAA",
  ]);
  const save = f.click("save");
  const request = f.sent.at(-1);
  assert.equal(request.type, "editor:save");
  assert.equal(request.baseRevision, "html-revision");
  assert.equal(request.data.replace(/<script[\s\S]*?<\/script>\s*/, ""), body);
  const feedback = f.api.readBlock(request.data);
  assert.equal(feedback.controls.choice, "draft choice");
  assert.equal(feedback.comments[0].text, "draft remark");
  f.message({ type: "editor:saved", requestId: request.requestId, revision: "saved-revision" });
  await flush();
  assert.equal(f.sent.at(-1).type, "editor:sendPrompt");
  f.message({ type: "editor:sent", requestId: f.sent.at(-1).requestId });
  await save;
});

test("refresh reads new image bytes and discards displaced body and image responses", async () => {
  const f = pageHarness();
  const body = '<body><img src="preview.png"></body>';
  f.reply(f.sent[0], body);
  const oldImage = f.images()[0];
  const oldImageRequest = f.sent.at(-1);
  f.click("reload");
  const oldPageRequest = f.sent.at(-1);
  f.click("reload");
  f.reply(f.sent.at(-1), body);
  const newImage = f.images()[0];
  const newImageRequest = f.sent.at(-1);
  assert.equal(newImageRequest.path, ".preview/preview.png");
  assert.notEqual(newImageRequest.requestId, oldImageRequest.requestId);
  f.reply(oldPageRequest, '<body><img src="old.png"></body>', "old-html");
  f.reply(newImageRequest, "Ag==", "new-png", imageReply);
  f.reply(oldImageRequest, "AQ==", "old-png", imageReply);
  await flush();
  assert.equal(f.images()[0], newImage);
  assert.equal(oldImage.src, undefined);
  assert.equal(newImage.src, "data:image/png;base64,Ag==");
});

test("PNG paths start at the page directory and reach the host relative to the mod root", async () => {
  const f = pageHarness();
  const files = ["placeholder.png", "assets/detail.png", "../preview.png", "../Textures/Items/watch.png",
    "../Textures/Items/../Paper/潮汐%20怀表.PNG", "../.preview/assets/../placeholder.png"];
  f.reply(f.sent[0], `<body>${files.map((file) => `<img src="${file}">`).join("")}</body>`);
  assert.deepEqual(f.sent.slice(1).map((request) => request.path), [
    ".preview/placeholder.png", ".preview/assets/detail.png", "preview.png", "Textures/Items/watch.png", "Textures/Paper/潮汐 怀表.PNG",
  ]);
  for (const request of f.sent.slice(1)) f.reply(request, "AQ==", "png", imageReply);
  await flush();
  assert.equal(f.images().length, files.length);
  assert.ok(f.images().every((image) => image.src === "data:image/png;base64,AQ=="));
  assert.equal(manifest.readScope, "mod");
});

test("a nested page resolves from its actual directory on Windows", () => {
  const f = pageHarness("C:\\Workspace\\your_mods\\demo\\.preview\\detail\\report.modpage.html");
  f.reply(f.sent[0], '<body><img src="local.png"><img src="../../art/portrait.png"></body>');
  assert.deepEqual(f.sent.slice(1).map((request) => request.path), [
    ".preview/detail/local.png", "art/portrait.png",
  ]);
});

test("paths outside the mod and non-PNG references stay out of the host and errors name the image", async () => {
  const f = pageHarness();
  const blocked = ["../../other/preview.png", "../assets/../../outside.png", "/outside.png", "//server/file.png",
    "C:\\outside.png", "https://example.com/preview.png", "preview.jpg", "../%2e%2e/outside.png", "path%2Fimage.png",
    "path%5Cimage.png", "broken%.png", "foo.png/.", "foo.png/subdir/.."];
  const files = [...blocked, "missing.png", "broken.png"];
  f.reply(f.sent[0], `<body>${files.map((file) => `<img src="${file}">`).join("")}</body>`);
  assert.deepEqual(f.sent.slice(1).map((request) => request.path), [".preview/missing.png", ".preview/broken.png"]);
  const images = f.images();
  for (const [i, path] of blocked.entries()) assert.ok(images[i].failure.includes(path));
  f.message({ type: "editor:error", requestId: f.sent[1].requestId, code: "READ_FAILED" });
  f.reply(f.sent[2], "Ag==", "broken-png", imageReply);
  await flush();
  assert.match(images.at(-2).failure, /Could not load image.*missing\.png/);
  images.at(-1).error();
  assert.match(images.at(-1).failure, /Could not load image.*broken\.png/);
});
