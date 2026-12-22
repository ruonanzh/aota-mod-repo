import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const toolSource = process.env.AOTA_TOOL_SOURCE ?? root;
const configPath = join(root, "mod-repo.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
const platform = process.platform === "win32" ? "windows" : "mac";
const manifest = 'id = "arena_warden"\n[meta]\nname = "Arena Warden"\nversion = "dev"\n';
const script = "data/gdpatch/mods/arena_warden/mod.gd";

function write(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, value);
}

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "aota-mod-tools-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const part of [".pi/extensions", ".pi/lib", "scripts/dev-harness.mjs"]) {
    mkdirSync(dirname(join(dir, part)), { recursive: true });
    cpSync(join(toolSource, part), join(dir, part), { recursive: true });
  }
  const dependency = join(toolSource, "vendor", "smol-toml");
  if (existsSync(dependency)) {
    mkdirSync(join(dir, "vendor"));
    cpSync(dependency, join(dir, "vendor", "smol-toml"), { recursive: true });
  }
  if (toolSource !== root) {
    // The unmodified donor harness needs a module directory at Bun startup.
    write(
      join(dir, "node_modules", "typebox", "package.json"),
      JSON.stringify({ name: "typebox", type: "module", main: "index.js" }),
    );
    write(join(dir, "node_modules", "typebox", "index.js"), "export const Type = {};");
  }
  cpSync(configPath, join(dir, "mod-repo.json"));
  const game = join(dir, "game");
  const mods = join(game, config.modInstall.path[platform]);
  const disabled = join(dirname(mods), "disabled");
  const source = join(dir, "your_mods", "player-choice");
  const record = join(source, ".pi-mod.json");
  const target = join(mods, "arena_warden");
  const inactive = join(disabled, "arena_warden");
  const state = join(dir, ".gamer-agent.local.json");
  write(join(game, config.game.executable[platform]), "");
  mkdirSync(mods, { recursive: true });
  write(state, JSON.stringify({ gameDir: game, modInstallDir: mods }));
  write(join(source, "gdpatch_mod.toml"), manifest);
  write(join(source, script), "extends Node\n");
  write(join(source, ".preview", "page.modpage.html"), "preview");
  write(join(source, "README.md"), "source notes");
  const invoke = (extension, tool, modDir = source, action, bunArgs = []) => {
    const out = execFileSync(
      "bun",
      [...bunArgs, "scripts/dev-harness.mjs", `.pi/extensions/${extension}.ts`, tool, JSON.stringify({ modDir, action })],
      { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    const [content, details] = out.split("--- details ---\n");
    return { content, details: JSON.parse(details) };
  };
  return {
    dir, game, mods, disabled, source, record, target, inactive, state,
    validate: (modDir) => invoke("mod-lint", "validate_mod", modDir),
    install: (modDir, action, bunArgs) => invoke("mod-install", "install_mod", modDir, action, bunArgs),
    uninstall: () => invoke("mod-install", "install_mod", source, "uninstall"),
  };
}

function assertPass({ content, details }) {
  assert.equal(details.ok, true, content);
  assert.match(content, /^PASS:/m);
  assert.doesNotMatch(content, /^NEXT:/m);
}

function assertFail({ content, details }) {
  assert.equal(details.ok, false, content);
  assert.match(content, /^FAIL:/m);
  assert.match(content, /^NEXT:/m);
}

test("validate and install the loose layout through the registered tools", t => {
  const s = setup(t);
  assertPass(s.validate("your_mods/player-choice"));
  assertPass(s.install());
  assert.equal(readFileSync(join(s.target, script), "utf8"), "extends Node\n");
  assert.equal(readFileSync(join(s.target, "gdpatch_mod.toml"), "utf8"), manifest);
  assert.equal(existsSync(join(s.target, ".preview")), false);
  assert.equal(existsSync(join(s.target, "README.md")), false);
  assert.equal(JSON.parse(readFileSync(s.record, "utf8")).installedDir, "arena_warden");
});

test("install, retry and update report the verified GDPatch ID, path and enabled state", t => {
  const s = setup(t);
  for (const [version, changed] of [["first", true], ["first", false], ["second", true]]) {
    write(join(s.source, script), "extends Node\n# " + version);
    const result = s.install();
    assertPass(result);
    const target = realpathSync(s.target);
    const verb = changed ? "Installed and verified" : "Verified the existing installation of";
    assert.equal(result.content.replace(/^--- content ---\r?\n/, '').trim(), [
      `PASS: ${verb} arena_warden.`, `Installed path: ${target}`, "Enabled: yes",
      "Restart the game through Steam to apply the mod.",
    ].join("\n"));
    assert.deepEqual(result.details, {
      ok: true, action: "install", modId: "arena_warden", installedDir: "arena_warden",
      installedPath: target, installed: true, verified: true, enabled: true, changed,
    });
    assert.equal(readFileSync(join(target, script), "utf8"), "extends Node\n# " + version);
  }
});

test("a damaged final installation rolls back before committing the receipt", t => {
  const s = setup(t);
  assertPass(s.validate()); // Initialize the harness before using Bun preload hooks.
  const preload = join(s.dir, "damage-install.mjs");
  const target = join(realpathSync(s.mods), "arena_warden");
  write(preload, `
    import fs from "node:fs";
    import { mock } from "bun:test";
    const original = fs.renameSync;
    mock.module("node:fs", () => ({
      ...fs,
      renameSync(from, to) {
        original(from, to);
        if (to === ${JSON.stringify(target)} && from.endsWith("incoming")) {
          fs.unlinkSync(${JSON.stringify(join(target, script))});
        }
      },
    }));
  `);
  const damaged = () => s.install(undefined, "install", ["--preload", preload]);
  assertFail(damaged());
  assert.equal(existsSync(s.target), false);
  assert.equal(existsSync(s.record), false);
  assertPass(s.install());
  const previous = readFileSync(s.record);
  write(join(s.source, script), "extends Node\n# update");
  assertFail(damaged());
  assert.deepEqual(readFileSync(s.record), previous);
  assert.equal(readFileSync(join(target, script), "utf8"), "extends Node\n");
});

test("uninstall removes only the recorded copy and receipt; retry and reinstall work", t => {
  const s = setup(t);
  const other = join(s.mods, "other", "keep.txt");
  write(other, "keep");
  assertPass(s.install(undefined, "install"));
  assert.equal(existsSync(s.disabled), false);
  const changed = "extends Node\n# edited after installation\n";
  write(join(s.source, script), changed);
  assertPass(s.uninstall());
  assert.equal(existsSync(s.target), false);
  assert.equal(existsSync(s.record), false);
  assert.equal(readFileSync(join(s.source, script), "utf8"), changed);
  assert.equal(readFileSync(join(s.source, ".preview", "page.modpage.html"), "utf8"), "preview");
  assert.equal(readFileSync(other, "utf8"), "keep");
  assertPass(s.uninstall());
  assertPass(s.install());
  assert.equal(readFileSync(join(s.target, script), "utf8"), changed);
});

test("uninstall preserves foreign and locally modified mods", t => {
  const s = setup(t);
  assertPass(s.install());
  const receipt = readFileSync(s.record);
  write(join(s.target,"player-notes.txt"),"keep");
  assertFail(s.uninstall());
  assert.deepEqual(readFileSync(s.record), receipt);
  assert.equal(readFileSync(join(s.target,"player-notes.txt"),"utf8"),"keep");
  rmSync(join(s.target,"player-notes.txt"));
  rmSync(s.record);
  assertFail(s.uninstall());
  assert.equal(existsSync(join(s.target,script)),true);
});

test("legacy inactive copies can be uninstalled without enabling them", t => {
  const s = setup(t);
  for (const moved of [false, true]) {
    assertPass(s.install());
    if (moved) {
      mkdirSync(s.disabled);
      renameSync(s.target, s.inactive);
    }
    const installed = moved ? s.inactive : s.target;
    write(join(installed, "gdpatch_disabled"), "");
    assertFail(s.install());
    assert.equal(existsSync(join(installed, "gdpatch_disabled")), true);
    assertPass(s.uninstall());
    assert.equal(existsSync(installed), false);
    assert.equal(existsSync(s.target), false);
    assert.equal(existsSync(s.record), false);
  }
});

test("uninstall validates the recorded ID and refuses ambiguous targets or links", t => {
  const s = setup(t);
  assertPass(s.install());
  const receipt = JSON.parse(readFileSync(s.record));
  write(s.record, JSON.stringify({...receipt, installedDir: "../other", name: "../other"}));
  assertFail(s.uninstall());
  assert.equal(existsSync(s.target),true);
  write(s.record, JSON.stringify(receipt));
  cpSync(s.target,s.inactive,{recursive:true});
  assertFail(s.uninstall());
  assert.ok(existsSync(s.target) && existsSync(s.inactive));
  rmSync(s.inactive,{recursive:true});
  renameSync(s.target,s.inactive);
  symlinkSync(s.inactive,s.target,"junction");
  assertFail(s.uninstall());
  assert.ok(existsSync(join(s.inactive,script)));
});

test("uninstall tolerates a missing target and changed workspace manifest", t => {
  const s = setup(t);
  assertPass(s.install());
  write(join(s.source,"gdpatch_mod.toml"),'invalid draft!\n');
  assertPass(s.uninstall());
  assert.equal(existsSync(s.target),false);
  write(join(s.source,"gdpatch_mod.toml"),manifest);
  assertPass(s.install());
  rmSync(s.target,{recursive:true});
  assertPass(s.uninstall());
  assert.equal(existsSync(s.record),false);
});

test("adopt an identical installation and protect changed or extra files", t => {
  const s = setup(t);
  write(join(s.target, "gdpatch_mod.toml"), manifest);
  write(join(s.target, script), "extends Node\n");
  assertPass(s.install());
  const extra = join(s.target, "notes.txt");
  write(extra, "player notes");
  write(join(s.source, script), "extends Node\n# updated\n");
  assertFail(s.install());
  assert.equal(readFileSync(extra, "utf8"), "player notes");
  assert.equal(readFileSync(join(s.target, script), "utf8"), "extends Node\n");
  rmSync(extra);
  assertPass(s.install());
  assert.equal(readFileSync(join(s.target, script), "utf8"), "extends Node\n# updated\n");
});

test("reject duplicate IDs, occupied paths, and a spoofed recorded mods directory", t => {
  const s = setup(t);
  const duplicate = join(s.mods, "different-name");
  write(join(duplicate, "gdpatch_mod.toml"), manifest);
  assertFail(s.install());
  assert.equal(existsSync(s.target), false);
  rmSync(duplicate, { recursive: true });
  write(s.target, "keep me");
  assertFail(s.install());
  assert.equal(readFileSync(s.target, "utf8"), "keep me");
  rmSync(s.target);
  const fake = join(s.dir, "fake");
  mkdirSync(fake);
  write(s.state, JSON.stringify({ gameDir: s.game, modInstallDir: fake }));
  assertPass(s.install());
  assert.equal(existsSync(join(fake, "arena_warden")), false);
});

test("reject symlinked artifacts and destinations without writing through them", t => {
  const s = setup(t);
  const external = join(s.dir, "external");
  mkdirSync(external);
  const sentinel = join(external, "untouched.txt");
  write(sentinel, "untouched");
  symlinkSync(external, s.target, "junction");
  assertFail(s.install());
  assert.equal(readFileSync(sentinel, "utf8"), "untouched");
  rmSync(s.target);
  if (platform !== "windows") symlinkSync(sentinel, join(s.mods, "unrelated-file-link"), "file");
  assertPass(s.install());
  rmSync(s.target, { recursive: true });
  const data = join(s.source, "data");
  rmSync(data, { recursive: true });
  symlinkSync(external, data, "junction");
  assertFail(s.validate());
  assertFail(s.install());
  assert.equal(existsSync(s.target), false);
});

test("validate standard Lua, loose scene, and PCK layouts without running mod code", t => {
  const s = setup(t);
  rmSync(join(s.source, "data"), { recursive: true });
  write(join(s.source, "patcher.lua"), "error('must not execute during validation')\n");
  assertPass(s.validate());
  rmSync(join(s.source, "patcher.lua"));
  write(join(s.source, script.replace(/\.gd$/, ".tscn")), "[gd_scene format=3]\n");
  assertPass(s.validate());
  rmSync(join(s.source, "data"), { recursive: true });
  const pack = Buffer.alloc(112);
  pack.write("GDPC");
  pack.writeUInt32LE(2, 4);
  pack.writeUInt32LE(4, 8);
  write(join(s.source, "data.pck"), pack);
  assertPass(s.validate());
  assertPass(s.install());
  assert.deepEqual(readFileSync(join(s.target, "data.pck")), pack);
});

test("reject malformed TOML, unsafe IDs, missing artifacts, and invalid PCK headers", t => {
  const s = setup(t);
  const file = join(s.source, "gdpatch_mod.toml");
  for (const invalid of [
    'id = "arena_warden"\n[meta\n',
    'id = "arena_warden"\nid = "second"\n',
    'id = "../other"\n',
    'id = "gdpatch"\n',
    'id = "arena_warden"\n[meta]\nversion = 1\n',
  ]) {
    write(file, invalid);
    assertFail(s.validate());
  }
  write(file, manifest);
  rmSync(join(s.source, "data"), { recursive: true });
  assertFail(s.validate());
  write(join(s.source, "data.pck"), Buffer.alloc(112));
  assertFail(s.validate());
  assertFail(s.install());
  assert.equal(existsSync(s.target), false);
});

test("return a prerequisite failure for absent runtime directories and throw on bad modDir", t => {
  const s = setup(t);
  rmSync(s.mods, { recursive: true });
  assertFail(s.install());
  assert.equal(existsSync(s.disabled), false);
  assert.throws(() => s.validate("your_mods/missing"), /INVALID_MOD_DIR/);
  assert.throws(() => s.install("your_mods/missing"), /INVALID_MOD_DIR/);
});

test("reject unsafe paths in the workspace install record before changing game files", t => {
  const s = setup(t);
  assertPass(s.install());
  const outside = join(s.dir, "outside");
  const file = join(outside, "untouched");
  write(file, "untouched");
  rmSync(s.record);
  symlinkSync(outside, s.record, "junction");
  write(join(s.source, script), "extends Node\n# updated\n");
  assertFail(s.install());
  assert.equal(readFileSync(file, "utf8"), "untouched");
  assert.equal(readFileSync(join(s.target, script), "utf8"), "extends Node\n");
});

test("reject a copied entry whose namespace still uses a different ID", t => {
  const f = setup(t);
  write(join(f.source, "gdpatch_mod.toml"), 'id = "new_champion"\n');
  assertFail(f.validate());
  assertFail(f.install());
  assert.equal(existsSync(join(f.mods, "new_champion")), false);
});

for (const [entry, source] of [
  ["mod.gd", "# Inert packaging fixture.\n"],
  ["mod.tscn", '[gd_scene format=3]\n[node name="Fixture" type="Node"]\n'],
]) {
  test(`reject a foreign ${entry} beside the matching mod entry`, t => {
    const f = setup(t);
    const foreign = `data/gdpatch/mods/sibling_sample/${entry}`;
    write(join(f.source, foreign), source);
    const validation = f.validate();
    const installation = f.install();
    assertFail(validation);
    assertFail(installation);
    assert.equal(installation.details.reason, "INVALID_ARTIFACTS");
    assert.ok(validation.content.includes(`The mod entry ${foreign} does not match the manifest ID.`));
    assert.equal(existsSync(f.target), false);
    assert.equal(existsSync(f.record), false);
  });
}

test("accept a loose scene and script in the manifest namespace", t => {
  const f = setup(t);
  const scene = script.replace(/\.gd$/, ".tscn");
  const contents = '[gd_scene format=3]\n[node name="Fixture" type="Node"]\n';
  write(join(f.source, scene), contents);
  assertPass(f.validate());
  assertPass(f.install());
  assert.equal(readFileSync(join(f.target, scene), "utf8"), contents);
  assert.equal(readFileSync(join(f.target, script), "utf8"), "extends Node\n");
});

test("accept loose asset replacements with no mod entry", t => {
  const f = setup(t);
  const asset = "data/content/fixture.txt";
  rmSync(join(f.source, script));
  write(join(f.source, asset), "replacement\n");
  assertPass(f.validate());
  assertPass(f.install());
  assert.equal(readFileSync(join(f.target, asset), "utf8"), "replacement\n");
});

test("adopt an identical mod with a legacy workspace install record", t => {
  const f = setup(t);
  write(join(f.target, "gdpatch_mod.toml"), manifest);
  write(join(f.target, script), "extends Node\n");
  write(f.record, JSON.stringify({ name: "arena_warden", installedDir: "arena_warden" }));
  write(join(f.source, script), "extends Node\n# changed\n");
  assertFail(f.install());
  write(join(f.source, script), "extends Node\n");
  assertPass(f.install());
  assert.match(JSON.parse(readFileSync(f.record, "utf8")).artifactHash, /^[0-9a-f]{64}$/);
});

test("install_mod leaves the read-only reference tree untouched", t => {
  const sample = setup(t);
  const reference = join(sample.dir, "reference", "arena_warden");
  cpSync(sample.source, reference, { recursive: true });
  assertPass(sample.validate(reference));
  assert.throws(() => sample.install(reference), /INVALID_MOD_DIR/);
  assert.equal(existsSync(join(reference, ".pi-mod.json")), false);
  assert.equal(existsSync(sample.target), false);
});

test("the contract describes the GDScript examples accepted by validate_mod", t => {
  const s = setup(t);
  assert.equal(config.loader, "gdpatch");
  assert.equal(config.entry.manifestFile, config.artifacts.manifest);
  for (const id of ["gladiator_health", "butcher_health", "arena_warden", "lighthouse_warden"]) {
    const source = join(root, "reference", id);
    assert.ok(existsSync(join(source, config.artifacts.manifest)));
    assert.ok(existsSync(join(source, config.artifacts.script.replace("<mod_id>", id))));
    assertPass(s.validate(source));
  }
});

test("legacy receipts require an identical workspace copy before uninstall", t => {
  const s = setup(t);
  assertPass(s.install());
  write(s.record, JSON.stringify({ name: "arena_warden", installedDir: "arena_warden" }));
  write(join(s.source, script), "extends Node\n# changed\n");
  assertFail(s.uninstall());
  assert.equal(existsSync(s.target), true);
  write(join(s.source, script), "extends Node\n");
  assertPass(s.uninstall());
  assert.equal(existsSync(s.target), false);
  assert.equal(existsSync(s.record), false);
});

test("uninstall rolls back the game copy if receipt removal fails", { skip: process.platform === "win32" || process.getuid?.() === 0 }, t => {
  const s = setup(t);
  assertPass(s.install());
  const before = readFileSync(s.record);
  chmodSync(s.source, 0o555);
  try {
    assertFail(s.uninstall());
    assert.deepEqual(readFileSync(s.record), before);
    assert.equal(readFileSync(join(s.target, script), "utf8"), "extends Node\n");
  } finally {
    chmodSync(s.source, 0o755);
  }
  assertPass(s.uninstall());
});

test("an unrecorded game returns NO_TARGET and creates no installation", t => {
  const s = setup(t);
  rmSync(s.state);
  const result = s.install();
  assertFail(result);
  assert.equal(result.details.reason, "NO_TARGET");
  assert.deepEqual(readdirSync(s.mods), []);
  assert.equal(existsSync(s.record), false);
  assert.equal(existsSync(s.state), false);
});

for (const conflict of ["active and inactive copies", "case variant", "invalid receipt"]) {
  test(`install preserves files after a conflict: ${conflict}`, t => {
    const s = setup(t);
    assertPass(s.install());
    let kept = s.target;
    if (conflict === "active and inactive copies") {
      cpSync(s.target, s.inactive, { recursive: true });
    } else if (conflict === "case variant") {
      kept = join(s.mods, "Arena_Warden");
      renameSync(s.target, kept);
    } else {
      write(s.record, "{broken");
    }
    const receipt = readFileSync(s.record);
    write(join(s.source, script), "extends Node\n# updated\n");
    const result = s.install();
    assertFail(result);
    assert.equal(result.details.reason, "INSTALL_CONFLICT");
    assert.deepEqual(readFileSync(s.record), receipt);
    assert.deepEqual(readdirSync(s.mods), [conflict === "case variant" ? "Arena_Warden" : "arena_warden"]);
    assert.equal(readFileSync(join(kept, script), "utf8"), "extends Node\n");
    if (conflict === "active and inactive copies") {
      assert.equal(readFileSync(join(s.inactive, script), "utf8"), "extends Node\n");
    }
  });
}

test("install restores the previous version if the final receipt rename fails", t => {
  const s = setup(t);
  assertPass(s.install());
  const receipt = readFileSync(s.record);
  const updated = "extends Node\n# updated\n";
  write(join(s.source, script), updated);
  const preload = join(s.dir, "fail-receipt.mjs");
  write(preload, `
    import fs from "node:fs";
    import { mock } from "bun:test";
    const original = fs.renameSync;
    mock.module("node:fs", () => ({
      ...fs,
      renameSync(from, to) {
        if (to === ${JSON.stringify(realpathSync(s.record))} && fs.readFileSync(${JSON.stringify(join(s.target, script))}, "utf8") === ${JSON.stringify(updated)}) {
          throw new Error("Injected receipt rename failure");
        }
        return original(from, to);
      },
    }));
  `);
  const result = s.install(undefined, "install", ["--preload", preload]);
  assertFail(result);
  assert.equal(result.details.reason, "COPY_FAILED");
  assert.match(result.details.detail, /Injected receipt rename failure/);
  assert.deepEqual(readFileSync(s.record), receipt);
  assert.equal(readFileSync(join(s.target, script), "utf8"), "extends Node\n");
  assert.equal(readdirSync(dirname(s.mods)).some(name => name.startsWith(".pi-mod-stage-")), false);
  assert.equal(readdirSync(s.source).some(name => name.startsWith(".pi-mod-record-")), false);
  assertPass(s.install());
  assert.equal(readFileSync(join(s.target, script), "utf8"), updated);
});

test("a read-only source directory preserves the installed copy and receipt", { skip: process.platform === "win32" || process.getuid?.() === 0 }, t => {
  const s = setup(t);
  assertPass(s.install());
  const receipt = readFileSync(s.record);
  write(join(s.source, script), "extends Node\n# requested update\n");
  chmodSync(s.source, 0o555);
  try {
    const result = s.install();
    assertFail(result);
    assert.equal(result.details.reason, "COPY_FAILED");
    assert.deepEqual(readFileSync(s.record), receipt);
    assert.equal(readFileSync(join(s.target, script), "utf8"), "extends Node\n");
  } finally {
    chmodSync(s.source, 0o755);
  }
});

test("validate a v4 PCK header and reject an out-of-bounds directory offset", t => {
  const s = setup(t);
  const path = join(s.source, "data.pck");
  const header = Buffer.alloc(132);
  header.write("GDPC");
  header.writeUInt32LE(4, 4);
  header.writeUInt32LE(4, 8);
  header.writeBigUInt64LE(128n, 32);
  write(path, header);
  assertPass(s.validate());
  header.writeBigUInt64LE(129n, 32); // Less than four bytes remain for the directory count.
  write(path, header);
  const invalid = s.validate();
  assertFail(invalid);
  assert.match(invalid.content, /Godot pack header/);
});
