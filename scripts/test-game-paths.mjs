import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  checkGameDir,
  checkModInstallDir,
  discoverGameDir,
  ensureGameDir,
  platformKey,
  readModRepoConfig,
  setPathWithFallback,
  statePath,
} from "../.pi/lib/game-paths.ts";

const config = readModRepoConfig(resolve(import.meta.dirname, ".."));

for (const platform of ["windows", "mac"]) {
  test(`validate the ${platform} executable, not another platform or a directory with its name`, (t) => {
    const game = mkdtempSync(join(tmpdir(), "aota-game-"));
    t.after(() => rmSync(game, { recursive: true, force: true }));
    const marker = join(game, config.game.executable[platform]);
    mkdirSync(marker, { recursive: true });
    assert.equal(checkGameDir(game, config, platform).ok, false);
    rmSync(marker, { recursive: true });
    writeFileSync(marker, "");
    assert.equal(checkGameDir(game, config, platform).ok, true);
      assert.equal(checkGameDir(marker, config, platform).ok, false);
    assert.equal(
      checkGameDir(game, config, platform === "mac" ? "windows" : "mac").ok,
      false,
    );
    const mods = join(game, config.modInstall.path[platform]);
    assert.equal(existsSync(mods), false);
    assert.equal(checkModInstallDir(mods, config, platform).ok, true);
    assert.equal(
      checkModInstallDir(join(dirname(mods), "disabled"), config, platform).ok,
      false,
    );
    assert.equal(
      discoverGameDir(config, { gameDir: game }, platform).gameDir,
      game,
    );
  });
}
test("record only the confirmed game and derived paths, and preserve the state on repeat", (t) => {
  const platform = platformKey();
  if (!config.game.executable[platform])
    return t.skip("AOTA workspace supports macOS and Windows");
  const work = mkdtempSync(join(tmpdir(), "aota-work-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const game = join(work, "game");
  const marker = join(game, config.game.executable[platform]);
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, "");
  const settings = {
    ...config,
    game: { ...config.game, installDirHint: { [platform]: game } },
  };
  assert.equal(
    setPathWithFallback(work, settings, "gameDir", join(work, "wrong")).status,
    "WARN",
  );
  const first = readFileSync(statePath(work), "utf8");
  assert.equal(ensureGameDir(work, settings).status, "already");
  assert.equal(readFileSync(statePath(work), "utf8"), first);
  const state = JSON.parse(first);
  assert.equal(state.gameDir, game);
  assert.equal(
    state.modInstallDir,
    join(game, config.modInstall.path[platform]),
  );
  assert.equal(state.workshopDir ?? null, null);
  assert.ok(!existsSync(state.modInstallDir));
  state.modInstallDir = join(work, "stale");
  writeFileSync(statePath(work), JSON.stringify(state));
  assert.equal(ensureGameDir(work, settings).status, "recorded");
});


test("a cached mod directory from a different game copy is stale", t => {
  const temp = mkdtempSync(join(tmpdir(), "aota-copies-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const installs = ["first", "second"].map(name => join(temp, name));
  for (const game of installs) {
    const marker = join(game, config.game.executable.mac);
    mkdirSync(dirname(marker), { recursive: true });
    writeFileSync(marker, "");
  }
  const mods = join(installs[1], config.modInstall.path.mac);
  assert.equal(checkModInstallDir(mods, config, "mac", installs[0]).ok, false);
  assert.equal(checkModInstallDir(mods, config, "mac", installs[1]).ok, true);
});
