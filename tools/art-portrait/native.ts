import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";

export function executable() {
  const base = resolve(import.meta.dirname, "../../vendor/unfake");
  if (process.env.UNFAKE_BIN) return resolve(process.env.UNFAKE_BIN);
  if (process.platform === "darwin" && process.arch === "arm64") return join(base, "macos-arm64/unfake");
  if (process.platform === "win32" && process.arch === "x64") return join(base, "windows-x64/unfake.exe");
  throw new Error("Set UNFAKE_BIN to a native unfake executable for this platform.");
}

export async function readPalette(palette: string) {
  const colors = (await readFile(palette, "utf8")).split(/\r?\n/).map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (!colors.length || colors.some((v) => !/^#[0-9a-f]{6}$/.test(v))) throw new Error("Use one #RRGGBB colour per line in the palette.");
  return colors;
}
