import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

if (process.argv.length > 3) {
  throw Error("Usage: node scripts/acceptance/run-player-reference.mjs [path/to/fbfh0jkgltt.jpg]");
}
const original = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(import.meta.dirname, "fixtures/fbfh0jkgltt.jpg");
const expected = "e0c922fe14ca6477ccfc82092cc99f5641dc55e2d749968c55b223526fe073a8";
if (createHash("sha256").update(readFileSync(original)).digest("hex") !== expected) {
  throw Error("Expected the original attachment fbfh0jkgltt.jpg. Its SHA-256 does not match.");
}
const nativeUnfake = (process.platform === "darwin" && process.arch === "arm64") ||
  (process.platform === "win32" && process.arch === "x64") || Boolean(process.env.UNFAKE_BIN);
if (!nativeUnfake) throw Error("The full portrait check requires a supported unfake binary.");

console.log("Original player JPG verified. Running the intercepted Ark upload and local portrait checks.");
const repo = resolve(import.meta.dirname, "../..");
const tests = ["playerRef sends original JPEG and WebP bytes", "a local concept crop derives a GPL palette"];
const outcome = spawnSync(process.execPath, ["--test", "--test-name-pattern", tests.join("|"),
  "scripts/test-static-art-extension.mjs", "scripts/test-static-art-tool.mjs"], {
  cwd: repo,
  env: { ...process.env, AOTA_ACCEPTANCE_PLAYER_JPG: original },
  stdio: "inherit",
});
if (outcome.error) throw outcome.error;
process.exitCode = outcome.status ?? 1;
