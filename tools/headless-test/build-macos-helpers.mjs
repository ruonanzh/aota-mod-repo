// Maintainer build. The player runner only stages the published binaries.
import { spawnSync } from "node:child_process";
import {
  mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  helperSha256, MACOS_HELPER_CHECKSUMS, MACOS_HELPER_DIR, MACOS_HELPER_FILES,
} from "./macos-helpers.mjs";

if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw Error("Build the headless libraries on Apple Silicon macOS.");
}

const root = resolve(import.meta.dirname, "../..");
const directory = join(root, MACOS_HELPER_DIR);
mkdirSync(directory, { recursive: true });
const temporary = mkdtempSync(join(directory, ".build-"));
const sources = {
  "quiet.dylib": ["scripts/acceptance/quiet_crash.c"],
  "isolate.dylib": ["tools/headless-test/isolate.m", "-framework", "Foundation"],
};
try {
  const checksums = {};
  for (const name of MACOS_HELPER_FILES) {
    const output = join(temporary, name);
    const [file, ...libraries] = sources[name];
    const result = spawnSync("/usr/bin/clang", [
      "-O2", "-dynamiclib", "-arch", "arm64", "-mmacosx-version-min=11.0",
      "-install_name", "@rpath/" + name, join(root, file), ...libraries, "-o", output,
    ], { encoding: "utf8", timeout: 60_000 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(result.stderr?.trim() || "clang failed.");
    checksums[name] = helperSha256(readFileSync(output));
  }
  writeFileSync(join(temporary, MACOS_HELPER_CHECKSUMS), JSON.stringify(checksums, null, 2) + "\n");
  for (const name of [...MACOS_HELPER_FILES, MACOS_HELPER_CHECKSUMS]) {
    renameSync(join(temporary, name), join(directory, name));
  }
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
