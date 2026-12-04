// Run against the Pi SDK used by the desktop host. Only the model replies use a local fixture.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { encodeGridPng } from "../../tools/art-grid/grid.ts";

const root = resolve(import.meta.dirname, "../..");
const host = resolve(
  process.argv[2] ?? join(root, "../pi-desktop/node_modules/@earendil-works/pi-coding-agent"),
);
assert(existsSync(join(host, "dist/cli.js")), "Pass the installed pi-coding-agent package directory.");
const temp = mkdtempSync(join(tmpdir(), "aota-pi-artists-"));
const workspace = join(temp, "workspace");
const agentDir = join(temp, "agent");
const artDir = join(workspace, "your_mods/sample/.preview");
const names = ["portrait-artist", "icon-grid-artist", "battle-grid-artist"];
const previews = new Set();
let parentReceipt = false;
let requests = 0;

function setup() {
  mkdirSync(artDir, { recursive: true });
  mkdirSync(agentDir);
  for (const name of [".pi", "tools", "vendor", "docs", "mod-repo.json", "AGENTS.md"])
    cpSync(join(root, name), join(workspace, name), { recursive: true });
  writeFileSync(join(artDir, "palette.txt"), "#111412\n#fdd769\n");
  writeFileSync(join(artDir, "battle.sprite"), "palette sample\ng = #fdd769\nsprite pose 2x2\n.g\ng.\nend\n");
  const rgba = Buffer.alloc(172 * 212 * 4);
  for (let y = 8; y < 48; y++) for (let x = 8; x < 40; x++) rgba.set([253, 215, 105, 255], 4 * (y * 172 + x));
  writeFileSync(join(artDir, "concept.png"), encodeGridPng({ width: 172, height: 212, rgba }));
}
function previewArgs(name) {
  const palette = "your_mods/sample/.preview/palette.txt";
  if (name === "portrait-artist")
    return {
      concept: "your_mods/sample/.preview/concept.png",
      palette,
      mirror: false,
      portraitRect: [0, 0, 172, 212],
      faceOrigin: [0, 0],
      outline: "#111412",
    };
  if (name === "battle-grid-artist")
    return { grid: "your_mods/sample/.preview/battle.sprite", block: "pose", palette, kind: "frame" };
  const side = 16;
  const rows = Array.from({ length: side }, (_, y) =>
    y === 3 ? "...g" + ".".repeat(side - 4) : ".".repeat(side),
  );
  return {
    grid: ["palette sample", "g = #fdd769", `sprite pose ${side}x${side}`, ...rows, "end"].join("\n"),
    block: "pose",
    palette,
    kind: "zodiac-symbol",
    outline: "#111412",
  };
}
function modelReply(body) {
  const tools = body.tools.map((t) => t.function.name);
  const history = body.messages
    .filter((m) => m.role === "tool")
    .map((m) => JSON.stringify(m.content))
    .join("\n");
  if (tools.includes("subagent")) {
    assert(tools.includes("codemode"));
    assert(
      !tools.includes("preview_aota_portrait") && !tools.includes("preview_aota_grid"),
      "Child tool exposed to parent",
    );
    assert(tools.includes("subagent"), "Missing model-only tool");
    if (!history)
      return {
        name: "codemode",
        args: {
          code: 'text(ALL_TOOLS.some(t => t.name === "subagent") ? "UNEXPECTED_EXPOSURE" : "MODEL_ONLY_OK");',
        },
      };
    assert(history.includes("MODEL_ONLY_OK"), "The subagent tool leaked into codemode.");
    if (!history.includes("ART_OK_")) {
      const tasks = names.map((agent) => ({
        agent,
        task: `Check your sample and return ART_OK_${agent} after the private tool succeeds.`,
      }));
      return { name: "subagent", args: { tasks } };
    }
    const offsets = names.map((n) => history.indexOf("ART_OK_" + n));
    assert(
      offsets.every((i) => i >= 0),
      "Missing artist in the parent receipt: " + history.slice(0, 500),
    );
    assert.deepEqual(
      offsets,
      [...offsets].sort((a, b) => a - b),
      "Batch returned out of order",
    );
    parentReceipt = true;
    return { text: "PARENT_CONFIRMED_ALL_THREE" };
  }
  const system = body.messages
    .filter((m) => ["system", "developer"].includes(m.role))
    .map((m) => JSON.stringify(m.content))
    .join("\n");
  const name = names.find((n) =>
    system.includes("# " + n[0].toUpperCase() + n.slice(1).replaceAll("-", " ")),
  );
  assert(name, "Child did not receive its project profile");
  const tool = name === "portrait-artist" ? "preview_aota_portrait" : "preview_aota_grid";
  const required = ["read", "write", "edit", "bash", "grep", tool];
  assert.deepEqual(tools.toSorted(), [...required, "codemode"].sort(), "Unexpected direct tools for " + name);
  if (!history) {
    const path = `your_mods/sample/.preview/${name}.cjs`;
    const content = `console.log("ART_BUILT_${name}");`;
    const code = [
      "const names = ALL_TOOLS.map(t => t.name);",
      `const missing = ${JSON.stringify(required)}.filter(n => !names.includes(n));`,
      "if (missing.length) throw Error('Missing artist tools: ' + missing);",
      "const removed = names.filter(n => ['powershell', 'find', 'ls'].includes(n));",
      "if (removed.length) throw Error('Unexpected artist tools: ' + removed);",
      `await tools.write(${JSON.stringify({ path, content })});`,
      `text(await tools.bash(${JSON.stringify({ command: "node " + path })}));`,
    ].join("\n");
    return { name: "codemode", args: { code } };
  }
  assert(history.includes("ART_BUILT_" + name), "Script failed: " + history.slice(-1000));
  if (body.messages.filter((m) => m.role === "tool").length === 1) {
    assert(tools.includes(tool), "Missing direct image preview for " + name);
    return { name: tool, args: previewArgs(name) };
  }
  assert(history.includes("PASS:"), "Artist preview failed: " + history.slice(-1000));
  previews.add(name);
  return { text: "ART_OK_" + name };
}
function responseSse(reply, id) {
  const chunk = (delta, reason = null) =>
    "data: " +
    JSON.stringify({
      id: "art-" + id,
      object: "chat.completion.chunk",
      created: 1,
      model: "art-fixture",
      choices: [{ index: 0, delta, finish_reason: reason }],
    }) +
    "\n\n";
  const delta = reply.name
    ? {
        tool_calls: [
          {
            index: 0,
            id: "call_" + id,
            type: "function",
            function: { name: reply.name, arguments: JSON.stringify(reply.args) },
          },
        ],
      }
    : { content: reply.text };
  return (
    chunk({ role: "assistant" }) +
    chunk(delta) +
    chunk({}, reply.name ? "tool_calls" : "stop") +
    "data: [DONE]\n\n"
  );
}

let fixtureError;
const server = createServer(async (req, res) => {
  try {
    assert(req.url.endsWith("/chat/completions"), "Unexpected route: " + req.url);
    assert(++requests <= 16, "Unexpected model retry loop");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const reply = modelReply(JSON.parse(Buffer.concat(chunks)));
    res.writeHead(200, { "content-type": "text/event-stream" }).end(responseSse(reply, requests));
  } catch (error) {
    fixtureError ??= error;
    res.writeHead(400).end("Invalid fixture request.");
  }
});
try {
  setup();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  writeFileSync(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "art-test": {
          baseUrl,
          api: "openai-completions",
          apiKey: "offline-fixture",
          models: [
            {
              id: "art-fixture",
              name: "Art fixture",
              input: ["text", "image"],
              contextWindow: 65536,
              maxTokens: 4096,
            },
          ],
        },
      },
    }),
  );
  const child = spawn(
    process.execPath,
    [
      join(host, "dist/cli.js"),
      "--approve",
      "--tools",
      "+codemode",
      "--offline",
      "--no-session",
      "--provider",
      "art-test",
      "--model",
      "art-fixture",
      "--thinking",
      "off",
      "--mode",
      "json",
      "-p",
      "Dispatch the three project artists and check their previews.",
    ],
    {
      cwd: workspace,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        HOME: temp,
        USERPROFILE: temp,
        TMP: temp,
        TEMP: temp,
        TMPDIR: temp,
        PI_OFFLINE: "1",
        PI_CODING_AGENT_DIR: agentDir,
        PI_SUBAGENTS_PI_CODING_AGENT_PACKAGE_ROOT: host,
        NO_PROXY: "127.0.0.1",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let output = "",
    errors = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  const timeout = setTimeout(() => child.kill("SIGKILL"), 60000);
  let code;
  try {
    [code] = await once(child, "close");
  } finally {
    clearTimeout(timeout);
  }
  if (fixtureError) throw fixtureError;
  assert.equal(code, 0, errors.slice(-1200) || output.slice(-1200));
  assert(parentReceipt && previews.size === 3, "Incomplete foreground dispatch: " + output.slice(-1200));
  assert(output.includes("PARENT_CONFIRMED_ALL_THREE"));
  console.log(
    "PASS Three project artists used their private tools and returned an ordered foreground receipt.",
  );
} finally {
  server.closeAllConnections();
  if (server.listening) await new Promise((ok) => server.close(ok));
  rmSync(temp, { recursive: true, force: true });
}
