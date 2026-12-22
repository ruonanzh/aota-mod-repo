import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const cwd = resolve(import.meta.dirname, "..");
const sdkFile = resolve(cwd, "../pi-desktop/node_modules/@earendil-works/pi-coding-agent/dist/index.js");

test("the trusted workspace exposes direct art tools without loading project art delegates", async t => {
  if (!existsSync(sdkFile)) return t.skip("Install the sibling pi-desktop dependencies for the SDK check.");
  const sdk = await import(pathToFileURL(sdkFile).href);
  const agentDir = await mkdtemp(join(tmpdir(), "aota-art-session-"));
  t.after(() => rm(agentDir, { recursive: true, force: true }));
  const modelRuntime = await sdk.ModelRuntime.create({
    authPath: join(agentDir, "auth.json"), modelsPath: null, refreshOnCreate: false,
  });
  const settingsManager = sdk.SettingsManager.create(cwd, agentDir, { projectTrusted: true });
  const services = await sdk.createAgentSessionServices({ cwd, agentDir, modelRuntime, settingsManager });
  assert.deepEqual(services.resourceLoader.getExtensions().errors, []);
  const { session } = await sdk.createAgentSessionFromServices({ services, sessionManager: sdk.SessionManager.inMemory(cwd) });
  try {
    await session.bindExtensions({ mode: "rpc" });
    const names = session.getActiveToolNames();
    assert(names.includes("generate_2d_asset"));
    assert(!names.includes("generate_concept_art"));
    const definitions = session.getAllTools();
    const referenceParams = definitions.find(tool => tool.name === "generate_2d_asset").parameters.properties;
    assert.equal(referenceParams.playerRef.type, "string");
    assert.equal(Object.hasOwn(referenceParams, "identity"), false);
    assert(referenceParams.type.anyOf.some(value => value.const === "static_pose"));
    const registered = definitions.map(tool => tool.name);
    assert.equal(registered.includes("subagent"), false);
    assert.deepEqual(registered.filter(name => name.startsWith("preview_aota_")), []);
    const art = session.agent.state.tools.find(tool => tool.name === "generate_2d_asset");
    for (const type of ["upgrade", "battle"]) {
      const result = await art.execute("refs-" + type, { action: "refs", type });
      assert.equal(result.details.ok, true);
      assert.match(result.content[0].text, type === "battle" ? /gladiator/ : /CHIVALRY/);
    }
  } finally {
    await session.dispose();
  }
});

test("extension imports stay in reloadable TypeScript throughout the local dependency graph", async () => {
  const { default: ts } = await import("../../pi-desktop/node_modules/typescript/lib/typescript.js");
  const entries = join(cwd, ".pi/extensions");
  const seen = new Set();
  function visit(file) {
    if (seen.has(file)) return;
    seen.add(file);
    const imports = ts.preProcessFile(readFileSync(file, "utf8"), true, true).importedFiles;
    for (const { fileName } of imports) {
      if (!fileName.startsWith(".")) continue;
      const target = resolve(dirname(file), fileName);
      const local = existsSync(target) ? target : target + ".ts";
      const name = relative(cwd, local).replaceAll("\\", "/");
      if (name === "vendor/smol-toml/index.cjs") continue; // Vendored third-party parser.
      assert.match(name, /\.ts$/, relative(cwd, file) + " imports " + name);
      visit(local);
    }
  }
  for (const entry of readdirSync(entries, { recursive: true })) {
    if (!/\.[cm]?[jt]s$/.test(entry)) continue;
    assert.match(entry, /\.ts$/);
    visit(join(entries, entry));
  }
});
