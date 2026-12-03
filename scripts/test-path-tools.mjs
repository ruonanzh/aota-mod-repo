import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const repo = resolve(import.meta.dirname, "..");
const platform =
  process.platform === "win32"
    ? "windows"
    : process.platform === "darwin"
      ? "mac"
      : "linux";
const names = {
  check_game_paths: "check-game-paths",
  set_game_dir: "set-game-dir",
  try_set_game_dir: "try-set-game-dir",
  check_runtime: "runtime-check",
  install_runtime: "runtime-install",
  install_mod: "mod-install",
  validate_mod: "mod-lint",
};
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "aota-path-tools-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of [
    ".pi/lib",
    ".pi/extensions",
    "vendor/smol-toml",
    "scripts/dev-harness.mjs",
    "reference/butcher_health",
  ]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(repo, file), join(root, file), { recursive: true });
  }
  const game = join(root, "game");
  const config = JSON.parse(readFileSync(join(repo, "mod-repo.json"), "utf8"));
  // Use fixture paths even when the test runs on a host without a supported game build.
  config.game.executable[platform] ??= "fixture-game";
  config.modInstall.path[platform] ??= "GDPatch/mods";
  config.game.installDirHint[platform] = game;
  const marker = join(game, config.game.executable[platform]);
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, "");
  const mods = join(game, config.modInstall.path[platform]);
  const cfg = join(root, "mod-repo.json");
  const state = join(root, ".gamer-agent.local.json");
  writeFileSync(cfg, JSON.stringify(config));
  mkdirSync(join(root, "your_mods"));
  cpSync(
    join(root, "reference/butcher_health"),
    join(root, "your_mods/sample"),
    { recursive: true },
  );
  function call(tool, args = {}) {
    const run = spawnSync(
      "bun",
      [
        "scripts/dev-harness.mjs",
        `.pi/extensions/${names[tool]}.ts`,
        tool,
        JSON.stringify(args),
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, HOME: root, USERPROFILE: root },
      },
    );
    if (run.error) throw run.error;
    if (run.status !== 0)
      return { error: run.stderr.match(/^error: (.*)$/m)?.[1] ?? run.stderr };
    const [content, details] = run.stdout.split("--- details ---\n");
    return {
      text: content.split("--- content ---\n")[1].trim(),
      details: JSON.parse(details),
    };
  }
  return { root, game, mods, config, cfg, state, call };
}

test("explicit path checks stay local; a matching install path can precede setup", (t) => {
  const f = fixture(t);
  const single = f.call("check_game_paths", { gameDir: f.game });
  assert.deepEqual(Object.keys(single.details.checked), ["gameDir"]);
  const onlyMods = f.call("check_game_paths", { modInstallDir: f.mods });
  assert.equal(onlyMods.details.ok, true);
  assert.match(onlyMods.text, /matches the game layout/);
  assert.equal(existsSync(f.mods), false);
  assert.equal(existsSync(f.state), false);
  const missing = f.call("check_game_paths");
  assert.equal(missing.details.ok, false);
  assert.deepEqual(missing.details.failed, ["gameDir", "modInstallDir"]);
  assert.match(missing.text, /^FAIL:/);
  assert.match(missing.text, /^NEXT:/m);
  assert.equal(f.call("try_set_game_dir").details.wroteState, true);
  assert.equal(f.call("try_set_game_dir").details.wroteState, false);
  assert.deepEqual(Object.keys(f.call("check_game_paths").details.checked), [
    "gameDir",
    "modInstallDir",
  ]);
});

test("a mixed path check reports the failure first and the valid path as a note", (t) => {
  const f = fixture(t);
  const result = f.call("check_game_paths", {
    gameDir: f.game,
    modInstallDir: join(f.game, "wrong"),
  });
  assert.equal(result.details.ok, false);
  assert.match(result.text, /^FAIL: modInstallDir /);
  assert.match(result.text, /^NOTE: gameDir .* \(verified\)$/m);
  assert.match(result.text, /^NEXT: /m);
  assert.doesNotMatch(result.text, /^PASS:/m);
});

test("blank inputs never check remembered paths or record fallback directories", (t) => {
  const f = fixture(t);
  const cached = JSON.stringify({ gameDir: f.game, modInstallDir: f.mods });
  writeFileSync(f.state, cached);
  for (const blank of ["", " \t"]) {
    for (const arg of [
      { gameDir: blank },
      { modInstallDir: blank },
      { gameDir: f.game, modInstallDir: blank },
    ]) {
      assert.match(
        f.call("check_game_paths", arg).error ?? "",
        /^INVALID_PATH_INPUT:/,
      );
    }
    assert.match(
      f.call("set_game_dir", { path: blank }).error ?? "",
      /^INVALID_PATH_INPUT:/,
    );
  }
  assert.equal(readFileSync(f.state, "utf8"), cached);
});

test("a Workshop request explains the unsupported feature and counts only supported paths", (t) => {
  const f = fixture(t);
  writeFileSync(
    f.state,
    JSON.stringify({
      gameDir: f.game,
      modInstallDir: f.mods,
      workshopDir: "old",
    }),
  );
  for (const path of ["old", ""]) {
    const result = f.call("check_game_paths", { workshopDir: path });
    assert.equal(result.details.ok, false);
    assert.deepEqual(result.details.checked, {});
    assert.match(result.text, /^FAIL: .*does not support Steam Workshop/);
    assert.match(result.text, /^NEXT:/m);
  }
  const mixed = f.call("check_game_paths", {
    workshopDir: "old",
    gameDir: f.game,
  });
  assert.equal(mixed.details.ok, true);
  assert.deepEqual(Object.keys(mixed.details.checked), ["gameDir"]);
  assert.match(mixed.text, /does not support Steam Workshop/);
  assert.doesNotMatch(f.call("check_game_paths").text, /workshop/i);
});

test("config failures use one error code across path consumers before they write", (t) => {
  const f = fixture(t);
  const bad = [
    null,
    "{",
    "null",
    JSON.stringify({ ...f.config, modInstall: {} }),
    JSON.stringify({ ...f.config, game: { ...f.config.game, executable: [] } }),
  ];
  for (const data of bad) {
    if (data === null) rmSync(f.cfg);
    else writeFileSync(f.cfg, data);
    const checks = [
      ["check_game_paths", { gameDir: f.game }],
      ["set_game_dir", { path: f.game }],
      ["try_set_game_dir", {}],
      ["install_mod", { modDir: "your_mods/sample" }],
    ];
    if (
      ["windows", "mac"].includes(platform) &&
      !(platform === "mac" && process.arch !== "arm64")
    ) {
      checks.push(["check_runtime", {}], ["install_runtime", {}]);
    }
    for (const [tool, args] of checks) {
      const result = f.call(tool, args);
      assert.match(
        result.error ?? JSON.stringify(result),
        /^INVALID_WORKSPACE_CONFIG:/,
        tool,
      );
    }
    assert.equal(existsSync(f.state), false);
    assert.equal(existsSync(f.mods), false);
  }
  assert.equal(
    f.call("validate_mod", { modDir: "your_mods/sample" }).details.ok,
    true,
  );
});

test("invalid workspace state is preserved until repaired or moved", t => {
  const f = fixture(t);
  const backup = f.state + ".bak";
  const damaged = '{"gameDir":';
  writeFileSync(f.state, damaged);
  for (const [tool, args] of [
    ["check_game_paths", {}],
    ["try_set_game_dir", {}],
    ["set_game_dir", { path: f.game }],
  ]) {
    const result = f.call(tool, args);
    assert.match(result.error ?? "", /^INVALID_WORKSPACE_STATE:/, tool);
    assert.ok(result.error.includes(f.state), tool);
    assert.equal(readFileSync(f.state, "utf8"), damaged);
  }
  const explicit = f.call("check_game_paths", { gameDir: f.game });
  assert.equal(explicit.details.ok, true);
  assert.equal(explicit.details.wroteState, false);
  assert.equal(readFileSync(f.state, "utf8"), damaged);

  renameSync(f.state, backup);
  assert.equal(f.call("try_set_game_dir").details.wroteState, true);
  assert.equal(f.call("check_game_paths").details.ok, true);
  assert.equal(readFileSync(backup, "utf8"), damaged);
});

test("an occupied state file is preserved and a failed write leaves no temporary file", (t) => {
  const f = fixture(t);
  mkdirSync(f.state);
  writeFileSync(join(f.state, "keep"), "original");
  const result = f.call("set_game_dir", { path: f.game });
  assert.match(result.error ?? "", /^STATE_WRITE_FAILED:/);
  assert.ok(result.error.includes(f.state));
  assert.equal(readFileSync(join(f.state, "keep"), "utf8"), "original");
  assert.equal(
    readdirSync(f.root).some((name) =>
      name.startsWith(".gamer-agent.local.json.tmp-"),
    ),
    false,
  );
});

test("path setters report the recorded path, including a discovered fallback", t => {
  const f = fixture(t);
  for (const [path, status] of [[f.game, "PASS"], [join(f.root, "wrong"), "WARN"]]) {
    const result = f.call("set_game_dir", { path });
    assert.ok(result.text.startsWith(status + ":"));
    assert.equal(result.details.status, status);
    assert.equal(result.details.recorded, f.game);
    assert.equal(result.details.wroteState, true);
    const state = JSON.parse(readFileSync(f.state, "utf8"));
    assert.equal(state.gameDir, f.game);
    assert.equal(state.modInstallDir, f.mods);
  }
  const again = f.call("try_set_game_dir");
  assert.match(again.text, /^PASS:/);
  assert.equal(again.details.gameDir, f.game);
  assert.equal(again.details.wroteState, false);
});
