import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readModRepoConfig } from "../.pi/lib/game-paths.ts";
import { configure, serverFile } from "./trio-port.mjs";

test("host settings sit beside mods on both platforms", () => {
  const config = readModRepoConfig(process.cwd());
  for (const platform of ["windows", "mac"]) {
    const base = platform === "mac" ? "astrals_game.app/Contents/MacOS" : "";
    assert.equal(serverFile("game", config, platform), join("game", base, "GDPatch", "astral_trio_server.json"));
  }
});

test("host port persists, rejects invalid and busy destinations, and resets", async t => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "trio-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "settings.json");
  assert.equal((await configure(file, "show")).port, 39731);
  const socket = createSocket("udp4");
  socket.bind(0, "127.0.0.1");
  await once(socket, "listening");
  const port = String(socket.address().port);
  try {
    await assert.rejects(configure(file, "set", port), { code: "EADDRINUSE" });
  } finally {
    socket.close();
    await once(socket, "close");
  }
  assert.equal((await configure(file, "set", port)).changed, true);
  assert.equal((await configure(file, "set", port)).changed, false);
  for (const bad of ["0", "1023", "65536", "1e4", "1024.5", ""]) {
    await assert.rejects(configure(file, "set", bad));
  }
  assert.equal((await configure(file, "show")).port, Number(port));
  // A real room may already own the default port on a developer machine.
  try {
    assert.equal((await configure(file, "reset")).port, 39731);
  } catch (error) {
    assert.equal(error.code, "EADDRINUSE");
    assert.equal(error.port, 39731);
    assert.equal((await configure(file, "show")).port, Number(port));
  }
  writeFileSync(file, '{"server_port":"1234"}');
  await assert.rejects(configure(file, "set", port));
  assert.equal(readFileSync(file, "utf8"), '{"server_port":"1234"}');
});
