import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathStat } from "../../.pi/lib/mod-identity.ts";

export const MACOS_HELPER_DIR = "vendor/headless/macos-arm64";
export const MACOS_HELPER_FILES = ["quiet.dylib", "isolate.dylib"];
export const MACOS_HELPER_CHECKSUMS = "checksums.json";

export function helperSha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function stageMacosHeadlessHelpers(workspace, temp) {
  const source = join(workspace, MACOS_HELPER_DIR);
  const manifest = join(source, MACOS_HELPER_CHECKSUMS);
  const invalid = "Invalid bundled macOS headless library checksums. Update the AOTA workspace and retry.";
  let checksums;
  try {
    if (!pathStat(manifest)?.isFile()) throw Error(invalid);
    checksums = JSON.parse(readFileSync(manifest, "utf8"));
  } catch {
    throw Error(invalid);
  }
  if (!MACOS_HELPER_FILES.every((name) =>
    typeof checksums?.[name] === "string" && /^[a-f0-9]{64}$/.test(checksums[name])
  )) throw Error(invalid);

  const verified = MACOS_HELPER_FILES.map((name) => {
    const file = join(source, name);
    if (!pathStat(file)?.isFile()) {
      throw Error(`Missing bundled macOS headless library: ${name}. Update the AOTA workspace and retry.`);
    }
    const bytes = readFileSync(file);
    if (helperSha256(bytes) !== checksums[name]) {
      throw Error(`Bundled macOS headless library checksum mismatch: ${name}. Update the AOTA workspace and retry.`);
    }
    return { name, bytes };
  });
  return verified.map(({ name, bytes }) => {
    const file = join(temp, name);
    writeFileSync(file, bytes, { flag: "wx" });
    return file;
  });
}
