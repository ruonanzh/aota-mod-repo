// Opt-in network acceptance. Launch three windowed game copies with offline Steam.
import assert from "node:assert/strict";
import { reportPreviews } from "./preview-report.mjs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createSocket } from "node:dgram";
import {
  closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, readdirSync, realpathSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { checkGameDir, readState, readModRepoConfig } from "../../.pi/lib/game-paths.ts";
import { inspectArtifacts } from "../../.pi/lib/mod-artifacts.ts";
import { resolveModDir } from "../../.pi/lib/mod-identity.ts";
import {
  newRunDirectory, copyTestGame, prepareLaunch, requireWindowsSteamClosed,
} from "../../tools/headless-test/platform.mjs";

import { configure, defaultPort, serverFile } from "../trio-port.mjs";

const portIndex = process.argv.indexOf("--server-port");
const hostPort = portIndex < 0 ? defaultPort : Number(process.argv[portIndex + 1]);
assert.ok(Number.isInteger(hostPort) && hostPort >= 1024 && hostPort <= 65535);
const root = realpathSync(process.cwd());
const platform = process.platform === "win32" ? "windows" : "mac";
assert.ok(platform === "windows" || (process.platform === "darwin" && process.arch === "arm64"));
const config = readModRepoConfig(root);
const recorded = checkGameDir(readState(root).gameDir, config, platform);
assert.ok(recorded.ok, "Record the game directory first");
const source = realpathSync(recorded.path);
const mod = resolveModDir(root, "your_mods/astral_trio", true);
const artifact = inspectArtifacts(mod);
assert.ok(artifact.ok, artifact.reason);
assert.equal(artifact.identity.id, "astral_trio");
const preview = join(mod, ".preview");
mkdirSync(preview, { recursive: true });
assert.equal(realpathSync(preview), preview);
const out = mkdtempSync(join(preview, "network-"));
const measure = process.argv.includes("--preview");
const loss = process.argv.includes("--preview-loss");
const dropAll = measure && process.argv.includes("--drop-previews");
const endpoint = measure ? process.env.TRIO_PUBLIC_ADDRESS : undefined;
const campaign = process.argv.includes("--campaign");
const edge = process.argv.includes("--edge");
const combo = process.argv.includes("--combo");
const partition = process.argv.includes("--timeout");
const desync = process.argv.includes("--desync");
const lag = process.argv.includes("--lag");
const outage = process.argv.includes("--outage");
const resume = process.argv.includes("--resume");
const idle = process.argv.includes("--idle");
if (measure && [loss, dropAll, lag].filter(Boolean).length > 1) throw new Error("Choose one preview loss mode");
if (loss && !measure) throw new Error("Use --preview-loss with --preview");
if (measure && (edge || campaign || partition || desync || outage || resume || idle))
  throw new Error("Run preview measurements separately");
if (endpoint && (lag || loss || dropAll))
  throw new Error("Use a single route for preview measurements");
let injected = 0;
let initialDropUntil = 0;
let outageStart = 0;
let restored = false;
console.log("Evidence:", out);

let packets = 0;
let dropped = 0;

async function delayedRoute() {
  const route = createSocket("udp4");
  let guestPort;
  const loopback = "127.0.0.1";
  route.on("message", (data, sender) => {
    if (outage) {
      // Drop the first handshake and let the retry use a new source port.
      initialDropUntil ||= Date.now() + 10000;
      if (Date.now() < initialDropUntil) {
        dropped++;
        return;
      }
    }
    if (sender.port !== hostPort && (outage || partition || resume || idle)) guestPort = sender.port;
    if (sender.port !== hostPort) guestPort ??= sender.port;
    if (sender.port !== hostPort && sender.port !== guestPort) return;
    const target = sender.port === hostPort ? guestPort : hostPort;
    packets++;
    if ((loss || dropAll) && sender.port !== hostPort) {
      const serial = Number(data.toString("utf8").match(/"serial":(\d+)/)?.[1]);
      if (serial && (dropAll || (serial <= 50 && serial % 4 === 0))) {
        injected++;
        dropped++;
        return;
      }
    }
    if (idle && existsSync(join(out, "idle-cut"))) {
      outageStart ||= Date.now();
      if (Date.now() - outageStart < 25000) {
        dropped++;
        return;
      }
      restored = true;
    }
    if (resume && sender.port !== hostPort && existsSync(join(out, "interrupted"))) {
      outageStart ||= Date.now();
      if (Date.now() - outageStart < 12000) {
        dropped++;
        return;
      }
      restored = true;
    }
    if (outage && existsSync(join(out, "lobby-cut"))) {
      outageStart ||= Date.now();
      if (Date.now() - outageStart < 12000) {
        dropped++;
        return;
      }
      restored = true;
    }
    if ((partition && sender.port !== hostPort && existsSync(join(out, "cut"))) || (lag && packets % 19 === 0)) {
      dropped++;
      return;
    }
    setTimeout(() => route.send(data, target, loopback), 40 + packets % 9);
  });
  route.bind(0, loopback);
  await once(route, "listening");
  return route;
}

async function play(index) {
  if (platform === "windows") requireWindowsSteamClosed();
  const temp = newRunDirectory(source);
  let route;
  try {
    const game = join(temp, "game");
    copyTestGame(source, game, platform);
    const mods = join(game, config.modInstall.path[platform], artifact.identity.id);
    for (const file of artifact.files) {
      const target = join(mods, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(mod, file), target);
    }
    if (index === 1 && portIndex >= 0) {
      await configure(serverFile(game, config, platform), "set", String(hostPort));
    }
    const launch = prepareLaunch(temp, game, config, root, platform);
    if (platform === "mac") {
      // The headless helper denies even loopback sockets. Keep the profile
      // overrides, offline autoload, bootstrap checks and crash handler.
      launch.env.AOTA_LIBRARIES = launch.env.AOTA_LIBRARIES.split(":")
        .filter(path => !path.endsWith("/isolate.dylib")).join(":");
    }
    if ((index > 1 && (lag || loss || dropAll)) || (index === 3 && (partition || outage || resume || idle))) route = await delayedRoute();
    const log = join(out, index + ".log");
    const engine = join(out, index + ".engine.log");
    const fd = openSync(log, "wx");
    let child;
    try {
      child = spawn(launch.command, [
        ...launch.args, "--windowed", "--resolution", "800x450",
        "--audio-driver", "Dummy", "--log-file", engine,
      ], {
        cwd: game, stdio: ["ignore", fd, fd], timeout: campaign ? 1800000 : partition ? 180000 : 120000, killSignal: "SIGKILL",
        env: {
          ...launch.env,
          AOTA_TEST_PROBE: join(import.meta.dirname, "trio.gd").replaceAll("\\", "/"),
          TRIO_ROLE: String(index),
          TRIO_ENDPOINT: endpoint ?? "",
          TRIO_PREVIEW: measure ? join(import.meta.dirname, "preview.gd").replaceAll("\\", "/") : "",
          TRIO_NO_PREVIEW: !measure && process.argv.includes("--drop-previews") ? "1" : "0",
          TRIO_LAYOUT: process.argv.includes("--layout") ? join(import.meta.dirname, "trio_layout.gd").replaceAll("\\", "/") : "",
          TRIO_CAMPAIGN: campaign ? join(import.meta.dirname, "campaign.gd").replaceAll("\\", "/") : "",
          TRIO_HOST_PORT: String(hostPort),
          TRIO_PORT: String(route?.address().port ?? hostPort),
          TRIO_OUT: out.replaceAll("\\", "/"),
          TRIO_IDLE: idle ? "1" : "0",
          TRIO_RESUME: resume ? "1" : "0",
          TRIO_OUTAGE: outage ? "1" : "0",
          TRIO_COMBO: combo ? "1" : "0",
          TRIO_EDGE: edge ? "1" : "0",
          TRIO_FAILURE: partition ? "timeout" : desync ? "desync" : "",
        },
      });
    } finally {
      closeSync(fd);
    }
    const [code] = await once(child, "exit");
    const files = readdirSync(launch.env.AOTA_TEST_USER_DIR, { recursive: true })
      .filter(file => file.endsWith(".save"));
    console.log(index + "P", code, files);
    const diagnostic = readFileSync(log, "utf8");
    const engineLog = readFileSync(engine, "utf8");
    const text = diagnostic + engineLog;
    assert.ok(!/SCRIPT ERROR|CHECK FAIL|NATIVE_FAIL/.test(text), "Game errors in " + log);
    assert.equal(code, 0);
    assert.match(text, /QA Steam offline/);
    assert.match(text, /QA Godot user data isolated/);
    assert.match(text, /CHECK PASS/);
    if (outage && index === 3) assert.match(text, /retrying join/);
    if (process.argv.includes("--layout")) {
      assert.ok(!text.includes("LAYOUT ISSUE"), "Layout errors in " + log);
      assert.ok(/LAYOUT frames=\d+ positions=\[[012], [012], [012]\] issues=0/.test(text), "Marker motion check failed in " + log);
    }
    if (index === 1) assert.ok(files.some(file => file.endsWith(campaign ? "player_history.save" : "player_run.save")));
    else assert.deepEqual(files, []);
    return readExecution(engineLog, diagnostic);
  } finally {
    if (route) {
      route.removeAllListeners("message");
      await delay(60);
      route.close();
    }
    rmSync(temp, { recursive: true, force: true });
  }
}

function readExecution(engineLog, diagnostic) {
  // stdout and stderr share one descriptor. A save log can interrupt a line
  // there. Godot serializes both streams in its per-process engine log.
  const log = engineLog.includes("TRIO ") ? engineLog : diagnostic;
  const trace = log.match(/TRIO \d+ [a-z_]+ [a-f0-9]{64}/g) ?? [];
  for (const [index, step] of trace.entries()) {
    assert.equal(Number(step.split(" ")[1]), index + 1, "Missing or repeated command");
  }
  if (partition || desync) return trace;
  const state = JSON.parse(log.match(/^OBS state (.+)$/m)[1]);
  if (campaign) {
    assert.ok(trace.filter(step => step.includes(" open ")).length > 1);
    assert.ok(trace.some(step => step.includes(" camp ")));
    assert.match(trace.at(-1), / finish /);
    assert.notEqual(state.won, state.lost);
  }
  return { trace, state };
}

async function waitForDashboardFlag(name) {
  const deadline = Date.now() + 60000;
  while (!existsSync(join(out, name))) {
    assert.ok(Date.now() < deadline, "Dashboard timeout: " + name);
    await delay(100);
  }
}

async function assignFromDashboard() {
  const origin = "http://127.0.0.1:39732";
  const pages = new Map();
  for (const stage of ["web-first", "web-closed", "web-second"]) {
    await waitForDashboardFlag(stage);
    const code = readFileSync(join(out, stage), "utf8");
    const response = await fetch(origin + "/status");
    assert.equal(response.status, 200, stage);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const html = await response.text();
    if (code) {
      assert.match(code, /^[0-9a-f]{8}$/);
      assert.ok(html.includes('id="room-code" readonly value="' + code + '"'), stage);
      assert.ok(html.includes('id="copy-code"'), stage);
      pages.set(stage, code);
    } else {
      assert.ok(!html.includes('id="room-code"'), stage);
      assert.ok(!html.includes(pages.get("web-first")), "Closed room code is visible");
    }
    if (stage === "web-second") assert.notEqual(code, pages.get("web-first"));
    if (stage === "web-first") {
      const main = await fetch(origin);
      assert.match(main.headers.get("content-security-policy"), /script-src 'self'/);
      assert.match(await main.text(), /<script defer src="\/dashboard\.js"/);
      const script = await fetch(origin + "/dashboard.js");
      assert.match(script.headers.get("content-type"), /^text\/javascript/);
      assert.match(await script.text(), /navigator\.clipboard\.writeText/);
    }
    writeFileSync(join(out, stage + "-checked"), "ok");
  }
  console.log("PASS: The same control page cleared the old code and published the new code.");
  await waitForDashboardFlag("web");
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  const path = (await page.text()).match(/action="(\/assign\/[^"]+\/2)"/)[1];
  for (const status of [303, 403]) {
    const response = await fetch(origin + path, {
      method: "POST", headers: { Origin: origin }, redirect: "manual",
    });
    assert.equal(response.status, status);
  }
}

const tasks = [1, 2, 3].map(play);
if (edge) tasks.push(assignFromDashboard());
const results = await Promise.allSettled(tasks);
if (packets) console.log({ packets, dropped });
for (const file of ["pin", "web-first", "web-second"]) {
  if (existsSync(join(out, file))) unlinkSync(join(out, file));
}
for (const result of results) {
  if (result.status === "rejected") throw result.reason;
}
const [host, mage, rogue] = results.map(result => result.value);
if (measure) {
  assert.deepEqual(host, mage);
  assert.deepEqual(host, rogue);
  assert.deepEqual(host.trace.map(step => step.split(" ")[2]), ["open", "cast"]);
  const route = endpoint ? "public" : loss ? "loss" : dropAll ? "drop-all" : lag ? "lag" : "local";
  reportPreviews(out, route, injected);
} else if (partition || desync) {
  if (partition) assert.ok(dropped > 0);
  if (desync) assert.notDeepEqual(host, rogue);
  console.log("PASS: Session ended on", partition ? "timeout" : "state mismatch");
} else {
  assert.ok(host.trace.length >= 4);
  assert.ok(host.trace.every(step => !/ (hover|skill|scroll|unscroll|delegate|cancel|target|end_action) /.test(step)));
  if (!edge && !campaign) assert.equal(host.trace.filter(step => step.includes(" move ")).length, combo ? 4 : 3);
  if (combo) assert.deepEqual(host.trace.map(step => step.split(" ")[2]), ["open", "move", "cast", "move", "cast", "move", "move", "next_turn"]);
  assert.deepEqual(host, mage);
  if (!edge) assert.deepEqual(host, rogue);
  else assert.deepEqual(host.trace.slice(0, rogue.trace.length), rogue.trace);
  if (lag) assert.ok(dropped > 0);
  if (outage || resume || idle) assert.ok(restored && dropped > 0);
  if (idle) assert.match(readFileSync(join(out, "3.engine.log"), "utf8"), /resumed 3P at step 0/);
  if (resume) assert.match(readFileSync(join(out, "3.engine.log"), "utf8"), /resumed 3P at step 2/);
  if (campaign) {
    console.log("Campaign:", host.state.won ? "victory" : "defeat", host.state.completed, "battles won,", host.state.xp, "XP");
  }
  console.log("PASS: Matching execution digests and local state.", host.trace.length, "steps");
}
