import assert from "node:assert/strict";
import test from "node:test";
import { checkResult } from "../tools/headless-test/run.mjs";

const ok = { status: 0, signal: null };
const startup = [
  "QUIET_CHECK armed",
  "QA native home isolated",
  "QA Godot user data isolated",
];

test("a successful probe must reach its own completion marker inside the isolated game", () => {
  const log = [...startup, "OBS HP 19", "CHECK PASS"].join("\n");
  assert.doesNotThrow(() => checkResult(log, ok, "initial", false));
  for (const marker of [...startup, "CHECK PASS"]) {
    assert.throws(() =>
      checkResult(log.replace(marker, ""), ok, "initial", false),
    );
  }
  assert.throws(() =>
    checkResult(
      [...startup, "CHECK PASS first assertion"].join("\n"),
      ok,
      "initial",
      false,
    ),
  );
});

test("timeouts, fatal signals, failed checks and script errors override a pass marker", () => {
  const log = [...startup, "CHECK PASS"].join("\n");
  for (const error of [
    "CHECK FAIL wrong owner",
    "SCRIPT ERROR: Invalid call",
    "ERROR: Unknown resource.",
  ]) {
    assert.throws(() => checkResult(log + "\n" + error, ok, "initial", false));
  }
  for (const outcome of [
    { status: 1 },
    { status: null, signal: "SIGKILL" },
    { error: Error("ETIMEDOUT") },
  ]) {
    assert.throws(() => checkResult(log, outcome, "initial", false));
  }
});

test("fresh-profile diagnostics are initial only and renderer teardown must follow completion", () => {
  const reset = "ERROR: Failed to load a player profile. Resetting.";
  const teardown =
    "ERROR: 242 RID allocations of type 'PN13RendererDummy14TextureStorage12DummyTextureE' were leaked at exit.";
  const log = [...startup, reset, "CHECK PASS", teardown].join("\n");
  assert.doesNotThrow(() => checkResult(log, ok, "initial", false));
  assert.throws(() => checkResult(log, ok, "cold", false));
  assert.throws(() =>
    checkResult(
      [...startup, teardown, "CHECK PASS"].join("\n"),
      ok,
      "initial",
      false,
    ),
  );
});

test("initial and cold probes must report exactly one matching run ID", () => {
  const log = [...startup, "CHECK RUN fixture-42", "CHECK PASS"].join("\n");
  const saved = checkResult(log, ok, "initial", true);
  assert.equal(saved, "CHECK RUN fixture-42");
  assert.doesNotThrow(() => checkResult(log, ok, "cold", true, saved));
  for (const wrong of [
    log.replace("42", "99"),
    log.replace("CHECK RUN fixture-42", ""),
    log + "\nCHECK RUN fixture-42",
  ]) {
    assert.throws(() => checkResult(wrong, ok, "cold", true, saved));
  }
});
