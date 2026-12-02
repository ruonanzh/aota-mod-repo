import { chmodSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

type VdfValue = string | VdfEntries;
type VdfEntries = Array<[string, VdfValue, number, number]>;

// Steam's text KeyValues format uses nested pairs and escaped quotes.
// Keep repeated keys so account or app selection can reject ambiguous data.
function parseVdf(source: string): VdfEntries {
  try {
    const tokenPattern = /\s+|\/\/[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"|[{}]|[^\s"{}]+/y;
    const tokens: Array<{ text: string; offset: number }> = [];
    while (tokenPattern.lastIndex < source.length) {
      const token = tokenPattern.exec(source)?.[0];
      if (token === undefined) return [];
      if (!/^\s|^\/\//.test(token)) tokens.push({ text: token, offset: tokenPattern.lastIndex - token.length });
    }

    let offset = 0;
    const decode = (token: string) => token.startsWith('"')
      ? token.slice(1, -1).replace(/\\(["\\])/g, "$1")
      : token;

    function readEntries(depth: number): VdfEntries {
      if (depth > 32) throw new Error("KeyValues nesting limit");
      const entries: VdfEntries = [];
      while (offset < tokens.length) {
        const key = tokens[offset++].text;
        if (depth && key === "}") return entries;
        const valueToken = tokens[offset++];
        const value = valueToken?.text;
        if (!value || key === "{" || key === "}" || value === "}") throw new Error("Invalid KeyValues pair");
        entries.push([decode(key), value === "{" ? readEntries(depth + 1) : decode(value), valueToken.offset, valueToken.offset + value.length]);
      }
      if (depth) throw new Error("Unclosed KeyValues object");
      return entries;
    }

    return readEntries(0);
  } catch {
    return [];
  }
}

function readVdf(path: string): VdfEntries {
  try {
    return parseVdf(readFileSync(path, "utf8"));
  } catch {
    return [];
  }
}

function get(entries: VdfEntries, key: string): VdfValue | undefined {
  const matches = entries.filter(([name]) => name.toLowerCase() === key.toLowerCase());
  return matches.length === 1 ? matches[0][1] : undefined;
}

function branch(entries: VdfEntries, ...keys: string[]): VdfEntries {
  for (const key of keys) {
    const value = get(entries, key);
    if (!Array.isArray(value)) return [];
    entries = value;
  }
  return entries;
}

function accountDirectory(steam: string): string | undefined {
  const users = branch(readVdf(join(steam, "config", "loginusers.vdf")), "users");
  const accounts = users.filter(([id, value]) => /^\d{17}$/.test(id) && Array.isArray(value));
  const recent = accounts.filter(([, value]) => Array.isArray(value) && get(value, "MostRecent") === "1");

  const registry = readVdf(join(steam, "registry.vdf"));
  const autoLogin = get(branch(registry, "Registry", "HKCU", "Software", "Valve", "Steam"), "AutoLoginUser");
  const auto = accounts.filter(([, value]) =>
    Array.isArray(value) && typeof autoLogin === "string" && autoLogin.length > 0 &&
    String(get(value, "AccountName") ?? "").toLowerCase() === autoLogin.toLowerCase(),
  );
  if (recent.length > 1 || auto.length > 1 || (recent.length && auto.length && recent[0][0] !== auto[0][0])) {
    return;
  }
  const selected = recent[0] ?? auto[0];
  if (!selected || accounts.filter(([id]) => id === selected[0]).length !== 1) return;
  const accountId = BigInt(selected[0]) - 76561197960265728n;
  if (accountId <= 0n || accountId > 4294967295n) return;
  return String(accountId);
}

export function launcherOption(launcher: string): string {
  return `"${launcher.replace(/["\\$`]/g, "\\$&")}" %command%`;
}

export function checkSteamLaunchOption(appId: string, expected: string): string | undefined {
  const steam = join(homedir(), "Library", "Application Support", "Steam");
  const account = accountDirectory(steam);
  if (!account) return "Steam account could not be determined from the local client settings.";
  const local = readVdf(join(steam, "userdata", account, "config", "localconfig.vdf"));
  if (!local.length) return "Steam launch option could not be read for the selected account.";
  const value = get(branch(local, "UserLocalConfigStore", "Software", "Valve", "Steam", "apps", appId), "LaunchOptions");
  if (typeof value !== "string" || !value.trim()) return "Steam launch option is missing for this game.";
  const option = value.trim();
  if (option === expected) return;
  // Additional arguments may follow the launcher and placeholder. Shell operators
  // and substitutions can change the command that Steam actually runs.
  const args = option.startsWith(expected) ? option.slice(expected.length) : "";
  const argumentList = /^(?:[ \t]+(?:[^\s"'\x60$;|&<>()\\#]|"[^"\\$\x60\r\n]*"|'[^'\r\n]*')+)+$/;
  if (args && argumentList.test(args) && !args.includes("%command%")) return;
  return "Steam launch option differs from the GDPatch launcher command.";
}

// Adapt the verified AOTA installation's targeted Steam KeyValues edit.
// Leave existing custom commands, other apps and the surrounding bytes alone.
export function addMissingLaunchOption(source: string, appId: string, expected: string): string | undefined {
  const apps = branch(parseVdf(source), "UserLocalConfigStore", "Software", "Valve", "Steam", "apps");
  const entries = apps.filter(([key]) => key === appId);
  if (entries.length !== 1 || !Array.isArray(entries[0][1])) return;
  const [, app, , afterBrace] = entries[0];
  const options = (app as VdfEntries).filter(([key]) => key.toLowerCase() === "launchoptions");
  const quoted = JSON.stringify(expected);
  if (!options.length) {
    const nl = source.includes("\r\n") ? "\r\n" : "\n";
    return source.slice(0, afterBrace) + nl + '\t'.repeat(6) + '"LaunchOptions"\t\t' + quoted + nl + source.slice(afterBrace);
  }
  if (options.length !== 1 || typeof options[0][1] !== "string" || options[0][1].trim()) return;
  const [, , start, end] = options[0];
  return source.slice(0, start) + quoted + source.slice(end);
}

function steamIsStopped(): boolean {
  // pgrep reports 1 only when no matching process exists.
  return spawnSync("/usr/bin/pgrep", ["-x", "steam_osx"], { stdio: "ignore", timeout: 1500 }).status === 1;
}

export function configureMissingSteamOption(appId: string, expected: string): boolean {
  const steam = join(homedir(), "Library", "Application Support", "Steam");
  const account = accountDirectory(steam);
  if (!account || !steamIsStopped()) return false;
  const root = realpathSync(steam);
  const local = join(root, "userdata", account, "config", "localconfig.vdf");
  const temp = local + ".aota-" + randomUUID();
  try {
    if (realpathSync(local) !== local || !lstatSync(local).isFile()) return false;
    const before = readFileSync(local);
    const next = addMissingLaunchOption(before.toString("utf8"), appId, expected);
    if (!next) return false;
    const mode = lstatSync(local).mode & 0o777;
    writeFileSync(temp, next, { flag: "wx", mode });
    chmodSync(temp, mode);
    if (!steamIsStopped() || accountDirectory(steam) !== account || !readFileSync(local).equals(before)) return false;
    renameSync(temp, local);
    return true;
  } catch {
    return false;
  } finally {
    rmSync(temp, { force: true });
  }
}
