import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function readSamples(directory, seat) {
  const data = new Map();
  const log = readFileSync(join(directory, seat + ".engine.log"), "utf8");
  for (const match of log.matchAll(/^PREVIEW (\w+) (\d+) (\w+) (\d+)/gm)) {
    const [, event, number, kind, time] = match;
    const serial = Number(number);
    const sample = data.get(serial) ?? { serial, kind };
    assert.equal(sample.kind, kind);
    assert.equal(sample[event], undefined, "Duplicate event for " + seat + "P " + number);
    sample[event] = Number(time);
    data.set(serial, sample);
  }
  return data;
}

function summarize(samples, seat) {
  const delivered = samples.filter(row => row[seat]?.receive).length;
  const applied = samples.filter(row => row[seat]?.apply).length;
  const durations = samples.filter(row => row[seat]?.draw).map(row => (row[seat].draw - row.actor.input) / 1000);
  durations.sort((a, b) => a - b);
  const percentile = p => durations.length ? Math.round(durations[Math.ceil(durations.length * p) - 1] * 10) / 10 : null;
  assert.ok(durations.every(n => n >= 0), "System clock moved backwards");
  return {
    total: samples.length,
    ...(seat !== "actor" && { delivered, applied, missing: samples.length - delivered }),
    drawn: durations.length,
    missedFrames: samples.length - durations.length,
    p50ms: percentile(0.5),
    p95ms: percentile(0.95),
    maxMs: percentile(1),
  };
}

export function reportPreviews(directory, route, injected) {
  const [host, actor, observer] = [1, 2, 3].map(seat => readSamples(directory, seat));
  const rows = [...actor.values()].map((sample, i) => {
    assert.equal(sample.serial, i + 1);
    assert.ok(sample.input && sample.sent && sample.draw);
    for (const peer of [host, observer]) {
      const seen = peer.get(sample.serial);
      if (seen) assert.equal(seen.kind, sample.kind);
    }
    return { actor: sample, host: host.get(sample.serial), observer: observer.get(sample.serial) };
  });
  assert.equal(rows.length, 50);
  const groups = {};
  for (const kind of ["all", "hover", "skill", "scroll", "unscroll"]) {
    const selected = rows.filter(row => kind === "all" || row.actor.kind === kind);
    assert.equal(selected.length, kind === "all" ? 50 : kind === "hover" ? 20 : 10);
    groups[kind] = Object.fromEntries(["actor", "host", "observer"].map(seat => [seat, summarize(selected, seat)]));
  }
  const report = { route, injected, groups, rows };
  writeFileSync(join(directory, "preview.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ route, injected, ...groups.all }));
  if (route === "local") {
    assert.equal(groups.all.host.drawn, 50);
    assert.equal(groups.all.observer.drawn, 50);
  } else if (route === "drop-all") {
    assert.equal(groups.all.host.delivered, 0);
    assert.equal(groups.all.observer.delivered, 0);
  } else if (route === "loss") {
    assert.equal(injected, 12);
    for (const row of rows) {
      if (row.actor.serial % 4 === 0) assert.ok(!row.host && !row.observer);
    }
    assert.ok(groups.all.host.drawn >= 30 && groups.all.observer.drawn >= 25);
  } else {
    assert.ok(groups.all.host.drawn && groups.all.observer.drawn);
  }
}
