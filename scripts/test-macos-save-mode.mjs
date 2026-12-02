import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const supported = process.platform === "darwin" && process.arch === "arm64";

test("macOS file creation preserves the caller's requested mode and umask", { skip: !supported }, (t) => {
  const work = mkdtempSync(join(tmpdir(), "aota-save-modes-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const exe = join(work, "save-mode-check");
  const build = spawnSync("/usr/bin/clang", [
    "-std=c11", "-Wall", "-Wextra", "-Werror", join(root, "scripts/acceptance/save_mode_check.c"), "-o", exe,
  ], { encoding: "utf8" });
  assert.equal(build.status, 0, build.error?.message ?? build.stderr);
  for (const variant of ["vanilla", "bundled"]) {
    const cwd = join(work, variant);
    mkdirSync(cwd);
    const env = { ...process.env };
    delete env.DYLD_INSERT_LIBRARIES;
    delete env.AOTA_EXPECT_LOADER;
    if (variant === "bundled") {
      // Test ordinary file I/O in isolation, without initializing an actual Godot game.
      env.GDPATCH_INIT = "1";
      env.DYLD_INSERT_LIBRARIES = join(root, "vendor/gdpatch/libgdpatch_loader.dylib");
      env.AOTA_EXPECT_LOADER = env.DYLD_INSERT_LIBRARIES;
    }
    const run = spawnSync(exe, [], { cwd, env, encoding: "utf8", timeout: 10000 });
    assert.equal(run.status, 0, run.error?.message ?? (run.stdout + run.stderr));
  }
});
