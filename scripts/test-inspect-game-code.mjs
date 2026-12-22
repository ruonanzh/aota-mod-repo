import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, dirname, relative } from "node:path";
import { registerHooks } from "node:module";
import { zstdCompressSync } from "node:zlib";
import { queryGame } from "../tools/inspect-game/query.mjs";
import { resourceFields, scriptLines } from "../tools/inspect-game/formats.mjs";

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const str = (text) => {
  const b = Buffer.from(text);
  return Buffer.concat([u32(b.length), b]);
};

function script() {
  const id = "fixture_effect";
  const characters = [...id].map((c) =>
    u32((c.codePointAt(0) ^ 0xb6b6b6b6) >>> 0),
  );
  // The token carries its original line even when an export omits source text.
  const data = Buffer.concat([
    u32(1),
    u32(1),
    u32(0),
    u32(3),
    u32(id.length),
    ...characters,
    u32(1),
    u32(1),
    u32(130),
    u32(8),
    Buffer.from([28]),
    u32(8),
    u32(131),
    u32(8),
  ]);
  return Buffer.concat([
    Buffer.from("GDSC"),
    u32(101),
    u32(data.length),
    zstdCompressSync(data),
  ]);
}

function sparseScript() {
  const numbers = [1, 2, 4, 6, 7, 9, 11, 13, 15];
  return Buffer.concat([
    Buffer.from("GDSC"), u32(101), u32(0),
    u32(0), u32(1), u32(1), u32(numbers.length),
    u32(1), u32(1),
    u32(4), u32(7), u32(4), u32(3),
    ...numbers.flatMap(n => n >= 7 && n < 15
      ? [u32(131), u32(n)] : [Buffer.from([28]), u32(n)]),
  ]);
}

test("search groups context by file and read pages by source number", t => {
  const run = fixture(t, "mac");
  writeFileSync(run.path, pack([["true.gdc", sparseScript()]]));
  const search = context => run({ action: "search", query: "true", context });
  assert.deepEqual(search().page, [
    "res://true.gd:7 [path, script: 4 matching lines]\n  2 | =\n  4 | =\n  6 | =\n> 7 |   true\n  9 | true\n  11 | true\n  13 | true\nNOTE: Showing the first of 4 matching lines.",
  ]);
  assert.equal(search(1).page[0].split("\n").length, 5);
  assert.equal(search(10).page[0].split("\n").length, 11);
  assert.deepEqual(search(0).page, ["res://true.gd:7 true [path, script: 4 matching lines]"]);
  const read = { action: "read", path: "true.gd", offset: 7, limit: 1 };
  assert.deepEqual(run(read).page, ["7 |   true"]);
  assert.equal(run(read).next, 9);
  const scoped = { action: "search", path: "true.gd", query: "TRUE", context: 1 };
  const hits = run(scoped);
  assert.equal(hits.total, 4);
  assert.equal(hits.page.join("\n"), "  6 | =\n> 7 |   true\n> 9 | true\n> 11 | true\n> 13 | true\n  15 | =");
  const middle = run({ ...scoped, path: "true.gdc", context: 0, offset: 2, limit: 2 });
  assert.equal(middle.page.join("\n"), "> 9 | true\n> 11 | true");
  assert.equal(middle.next, 4);
});

test("script search pages by hits under byte limits and read filters fields before paging", t => {
  const run = fixture(t, "windows", true);
  const row = "a".repeat(18000);
  writeFileSync(run.path, pack([
    ["demo.gd", row + "\n" + row],
    ["a.tscn", "abc\nno\nabc2\nabc3"],
    ["localization/zh.po", 'msgid "abc1"\nmsgstr "a"\n\nmsgid "abc2"\nmsgstr "b"'],
  ]));
  const q = { action: "search", path: "demo.gd", query: "a", context: 0 };
  assert.equal(run(q).next, 2);
  assert.deepEqual(run({ ...q, offset: 2 }).page, ["> 2 | " + row]);
  assert.equal(run({ ...q, query: "demo" }).total, 0);
  assert.deepEqual(run({ action: "read", path: "a.tscn", query: "abc", offset: 2, limit: 1 }).page, ["abc2"]);
  assert.match(run({ action: "translate", query: "abc", offset: 2, limit: 1 }).page[0], /abc2/);
});

test("dense script matches advance under the byte budget with no duplicate hit markers", t => {
  const run = fixture(t, "windows", true);
  const lines = Array(90).fill("match " + "界".repeat(300));
  writeFileSync(run.path, pack([["dense.gd", lines.join("\n")]]));
  const hits = [];
  let offset = 1;
  while (offset !== null) {
    const result = run({ action: "search", query: "match", path: "dense.gd", offset, limit: 90 });
    assert.ok(Buffer.byteLength(result.page.join("\n")) <= 32768);
    const marked = result.page.filter(line => line.startsWith("> "));
    assert.ok(marked.length > 0 && marked.length < lines.length);
    hits.push(...marked.map(line => Number(line.split(" ")[1])));
    assert.equal(result.next, hits.length === lines.length ? null : offset + marked.length);
    offset = result.next;
  }
  assert.deepEqual(hits, lines.map((_, i) => i + 1));
});

test("context pagination keeps complete files in compact search order", t => {
  const run = fixture(t, "windows", true);
  const names = Array.from({ length: 49 }, (_, i) => "script" + i);
  writeFileSync(run.path, pack(names.map(name => [name + ".gdc", sparseScript()])));
  const search = (context, offset) => run({ action: "search", query: "true", context, offset });
  for (const context of [0, 3]) {
    const first = search(context, 1);
    assert.equal(first.next, 46);
    const second = search(context, first.next);
    assert.equal(second.next, null);
    const pages = [...first.page, ...second.page];
    assert.deepEqual(pages.map(block => block.split(":7")[0]), names.map(name => "res://" + name + ".gd"));
    for (const block of pages) {
      assert.equal(block.split("\n").length, context ? 9 : 1);
      if (context) assert.match(block, /> 7 \|   true.*NOTE: Showing the first of 4 matching lines\.$/s);
    }
  }
});

function pack(entries) {
  const directory = [u32(entries.length)];
  const content = [];
  let offset = 0;
  for (const [name, value] of entries) {
    const bytes = Buffer.from(value);
    directory.push(str(name), u64(offset), u64(bytes.length), Buffer.alloc(20));
    content.push(bytes);
    offset += bytes.length;
  }
  return Buffer.concat([
    Buffer.from("GDPC"),
    u32(4),
    u32(4),
    u32(7),
    u32(0),
    u32(2),
    u64(40),
    u64(40 + offset),
    ...content,
    ...directory,
  ]);
}

function resource() {
  const section = Buffer.concat([
    str("Resource"),
    u32(2),
    u32(0),
    u32(3),
    u32(16),
    u32(1),
    u32(24),
    u32(3),
    u32(0),
  ]);
  const header = Buffer.concat([
    Buffer.from("RSRC"),
    u32(0),
    u32(0),
    u32(4),
    u32(7),
    u32(6),
    str("Resource"),
    u64(0),
    u32(2),
    u64(0),
    Buffer.alloc(44),
    u32(2),
    str("hp"),
    str("logic"),
    u32(1),
    str("Script"),
    str("res://demo.gd"),
    u64(0),
    u32(1),
    str("local://example"),
  ]);
  return Buffer.concat([header, u64(header.length + 8), section]);
}

function fixture(t, platform, embedded = false) {
  const root = mkdtempSync(join(tmpdir(), "aota-inspect-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const game = join(root, "steamapps/common/Example");
  const path =
    platform === "mac"
      ? join(
          game,
          "astrals_game.app/Contents/Resources/Attack of the Astrals.pck",
        )
      : join(game, embedded ? "astrals_game.exe" : "astrals_game.pck");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    join(root, "steamapps/appmanifest_3991790.acf"),
    '"buildid" "321"',
  );
  const catalog =
    'msgctxt "reward"\nmsgid "Move"\nmsgid_plural "Moves"\nmsgstr[0] ""\n"行"\n"动"\n\nmsgid "Move twice"\nmsgstr "行动两次"';
  const entries = [
    ["localization/zh.po", catalog],
    ["alternate/demo.gd", "extends Node"],
    ["standalone.gdc", script()],
    ["demo.gd.remap", '[remap]\npath="res://demo.gdc"'],
    ["demo.gdc", script()],
    ["demo.tres.remap", '[remap]\npath="res://.godot/test.res"'],
    [".godot/test.res", resource()],
  ];
  for (let i = 0; i < 48; i++)
    entries.push(["icons/example" + i + ".png.import", ""]);
  const bytes = pack(entries);
  writeFileSync(
    path,
    embedded
      ? Buffer.concat([
          Buffer.from("fixture-exe"),
          bytes,
          u64(bytes.length),
          Buffer.from("GDPC"),
        ])
      : bytes,
  );
  return Object.assign(q => queryGame(game, platform, q), { root, game, path });
}

for (const [platform, embedded] of [
  ["mac", false],
  ["windows", false],
  ["windows", true],
]) {
  test(
    "pack lookup, translation, remaps and caller search: " +
      platform +
      " embedded=" +
      embedded,
    (t) => {
      const run = fixture(t, platform, embedded);
      const translation = run({ action: "translate", query: "行动" });
      assert.equal(translation.source, basename(run.path));
      assert.equal(translation.provenance.steamBuild, "321");
      assert.equal(translation.provenance.godotVersion, "4.7.0");
      assert.match(translation.provenance.packIndex, /^[a-f0-9]{16}$/);
      assert.deepEqual(JSON.parse(translation.page[0]), {
        msgctxt: "reward",
        msgid: "Move",
        msgid_plural: "Moves",
        "msgstr[0]": "行动",
      });
      const r = run({ action: "read", path: "res://demo.tres" });
      assert.equal(r.partial, false);
      assert.ok(r.page.includes("hp = 16"));
      assert.ok(r.page.includes('logic = "res://demo.gd"'));
      assert.deepEqual(
        run({ action: "read", path: "res://demo.gd" })
          .page,
        ["8 | fixture_effect = true"],
      );
      assert.match(
        run({ action: "search", query: "fixture_effect" }).page[0],
        /(?:demo|standalone).gd:8/,
      );
      const plain = { action: "read", path: "alternate/demo.gd" };
      assert.deepEqual(run(plain).page, ["1 | extends Node"]);
      assert.equal(run({ action: "search", query: "icons/example", limit: 100 }).page.length, 48);
      const results = run({ action: "search", query: "demo.gd" });
      assert.equal(results.page[0], "res://demo.gd [path]");
      assert(results.page.includes("res://alternate/demo.gd [path]"));
      assert.equal(results.page.filter(path => path.startsWith("res://demo.gd ")).length, 1);
      const prefixed = run({ action: "search", query: "res://demo.gd" });
      assert.deepEqual(prefixed.page, results.page);
      const merged = run({ action: "search", query: "demo" });
      assert.equal(merged.total, 3);
      assert(merged.page.includes("res://demo.tres [path, serialized text or reference]"));
      const both = run({ action: "search", query: "e", context: 0 });
      assert(both.page.includes("res://demo.gd:8 fixture_effect = true [path, script: 1 matching lines]"));
      assert.equal(run({ action: "search", query: "res://standalone.gd" }).page[0], "res://standalone.gd [path]");
      assert.deepEqual(run({ action: "read", path: "res://standalone.gd" }).page, ["8 | fixture_effect = true"]);
      assert.equal(run({ action: "search", query: "unmatched" }).total, 0);
      const first = run({ action: "search", query: "icons/example" });
      assert.equal(first.next, 46);
      assert.equal(
        run({ action: "search", query: "icons/example", offset: first.next }).page
          .length,
        3,
      );
      assert.throws(
        () => run({ action: "read", path: "res://missing.gd" }),
        { code: "PACK_ENTRY_NOT_FOUND" },
      );
    },
  );
}

test("read preserves long UTF-8 rows and never repeats an oversized page", t => {
  const run = fixture(t, "mac");
  const row = "界".repeat(10000);
  const full = "a".repeat(32500);
  writeFileSync(run.path, pack([["long.tscn", [row, row, full, "a".repeat(32768)].join("\n")]]));
  const read = offset => run({ action: "read", path: "res://long.tscn", offset });
  for (const [offset, expected] of [row, row, full].entries()) {
    const result = read(offset + 1);
    assert.deepEqual(result.page, [expected]);
    assert.equal(result.next, offset + 2);
  }
  assert.throws(() => read(4), /Resource field 4 exceeds the 32 KiB page budget/);
  assert.equal(read(5).next, null);
});

test("the registered inspect tool keeps provenance out of text and distinguishes query failures", async t => {
  const platform = process.platform === "darwin" ? "mac" : process.platform === "win32" ? "windows" : "linux";
  const { root, game, path } = fixture(t, platform);
  mkdirSync(join(root, "tools"));
  cpSync(new URL("../tools/inspect-game", import.meta.url), join(root, "tools/inspect-game"), { recursive: true });
  writeFileSync(join(root, ".gamer-agent.local.json"), JSON.stringify({ gameDir: game }));
  writeFileSync(join(root, "mod-repo.json"), JSON.stringify({
    game: { name: "Example", executable: { [platform]: relative(game, path) } },
    modInstall: { relativeTo: "gameDir", path: { [platform]: "mods" } },
  }));
  const hook = registerHooks({
    resolve(specifier, context, next) {
      return next(specifier === "../lib/game-paths" ? specifier + ".ts" : specifier, context);
    },
  });
  let tool;
  try {
    const { default: register } = await import("../.pi/extensions/inspect-game-code.ts");
    register({ registerTool: definition => { tool = definition; } });
  } finally {
    hook.deregister();
  }
  const execute = params => tool.execute("inspect", params, undefined, undefined, { cwd: root });
  const read = path => execute({ action: "read", path });
  const valid = { action: "search", query: "demo" };
  for (const [params, code] of [
    [{ action: "export" }, "INVALID_ACTION"],
    [{ ...valid, offest: 45 }, "UNKNOWN_PARAMETER"],
    [{ ...valid, typeID: 1 }, "UNKNOWN_PARAMETER"],
    [{ ...valid, path: "demo.tres" }, "INVALID_PATH"],
    [{ ...valid, path: " " }, "INVALID_PATH"],
    [{ ...valid, locale: "zh" }, "INVALID_PARAMETER"],
    [{ action: "translate", query: "test", locale: "" }, "INVALID_LOCALE"],
    [{ action: "translate", query: "test", path: "x" }, "INVALID_PARAMETER"],
    [{ action: "read", path: " " }, "INVALID_PATH"],
    [{ action: "read", path: "res://demo.gd", query: " " }, "INVALID_QUERY"],
    [{ ...valid, query: " " }, "INVALID_QUERY"],
    ...[0, -1, 1.9, 1e20, "45", null].map(offset => [{ ...valid, offset }, "INVALID_OFFSET"]),
  ]) {
    const expected = new RegExp("^" + code + ":");
    assert.throws(() => tool.prepareArguments(params), { message: expected });
    await assert.rejects(execute(params), { message: expected });
  }
  const scriptRead = { action: "read", path: "demo.gd" };
  for (const [params, code] of [
    ...[-1, 11, 1.5, "1", null].map(context => [{ ...valid, context }, "INVALID_CONTEXT"]),
    ...[0, -1, 1.5, 1e20, "1", null].map(limit => [{ ...scriptRead, limit }, "INVALID_LIMIT"]),
    [{ ...scriptRead, query: "x" }, "INVALID_PARAMETER"],
    [{ ...valid, line: 1 }, "UNKNOWN_PARAMETER"],
    [{ ...scriptRead, context: 0 }, "INVALID_PARAMETER"],
    [{ ...scriptRead, path: "demo.tres", line: 1 }, "UNKNOWN_PARAMETER"],
  ]) {
    assert.throws(() => tool.prepareArguments(params), { message: new RegExp("^" + code + ":") });
  }
  const output = async params => (await execute(params)).content[0].text;
  assert.match(await output({ ...valid, query: "fixture_effect" }), /demo.gd:8 \[script: 1 matching line\]\n> 8 \| fixture_effect/);
  assert.match(await output({ ...scriptRead, offset: 7 }), /^PASS:.*NOTE: Source line 7 is unavailable. Reading from line 8.*8 \| fixture_effect/s);
  assert.equal(await output({ ...scriptRead, offset: 9 }), "WARN: Source line 9 exceeds the last available line 8.\nNEXT: Use offset=8 or an earlier source line.");
  assert.equal(await output({ ...valid, path: "demo.gd", query: "fixture" }),
    "PASS: " + basename(path) + "\nSource: res://demo.gd\nMatching lines: 1\n> 8 | fixture_effect = true");
  assert.match(await output({ ...valid, path: "demo.gd" }), /Matching lines: 0\nNo matching results on this page\./);
  assert.match(await output({ ...valid, offset: 4 }), /NOTE: offset=4 is past the 3 available results.$/);
  assert.match(await output({ ...valid, query: "unmatched", offset: 4 }), /No matching results on this page.$/);
  const success = await read("res://demo.gd");
  assert.equal(success.content[0].text.split("\n")[0], "PASS: " + basename(path));
  assert.equal(success.details.provenance.steamBuild, "321");
  assert.equal(success.details.provenance.godotVersion, "4.7.0");
  assert.match(success.details.provenance.packIndex, /^[a-f0-9]{16}$/);
  assert.match(success.content[0].text, /8 \| fixture_effect = true/);
  const missing = await read("res://missing.gd");
  assert.equal(missing.details.reason, "PACK_ENTRY_NOT_FOUND");
  assert.equal(missing.details.ok, true);
  assert.match(missing.content[0].text, /^WARN: PACK_ENTRY_NOT_FOUND/);
  assert.match(missing.content[0].text, /NEXT: Search for the resource name/);
  const search = (query, offset = 1) => execute({ action: "search", query, offset });
  const empty = await search("unmatched");
  assert.equal(empty.details.total, 0);
  assert.match(empty.content[0].text, /Matching files: 0/);
  assert.match(empty.content[0].text, /^PASS:/);
  const first = await search("icons/example");
  assert.equal(first.details.nextOffset, 46);
  assert.match(first.content[0].text, /^PASS:/);
  const last = await search("icons/example", first.details.nextOffset);
  assert.equal(last.details.nextOffset, null);
  assert.match(last.content[0].text, /^PASS:/);
  writeFileSync(path, pack([
    ["broken.gdc", "invalid script"],
    ["demo.gd", "extends Node"],
    ["bad.tres.remap", "invalid"],
    ["stale.tres.remap", 'path="res://missing.res"'],
    ["fourth.gdc", "invalid"],
    ["after/demo.gd", "extends Node"],
  ]));
  const partial = await execute({ action: "search", query: "demo.gd" });
  assert.equal(partial.content[0].text.split("\n")[0], "PARTIAL: " + basename(path));
  assert.equal(partial.details.partial, true);
  assert.equal(partial.details.provenance.steamBuild, "321");
  assert.equal(partial.details.total, 2);
  assert.match(partial.content[0].text, /Matching files: 2/);
  assert.match(partial.content[0].text, /res:\/\/demo.gd.*after\/demo.gd.*NOTE: Could not read 4 entries[.].*broken.gdc.*bad.tres.remap.*stale.tres.remap/s);
  assert.doesNotMatch(partial.content[0].text, /fourth.gdc/);
  assert.match(partial.content[0].text, /NEXT: Check the listed entries/);
  const incomplete = await search("unmatched");
  assert.equal(incomplete.details.total, 0);
  assert.match(incomplete.content[0].text, /^PARTIAL:/);
  writeFileSync(path, pack([["stale.tres.remap", '[remap]\npath="res://.godot/missing.res"']]));
  const failed = await read("res://stale.tres");
  assert.equal(failed.details.reason, "PACK_READ");
  assert.match(failed.content[0].text, /^FAIL: .*\nNEXT:/);
  writeFileSync(path, pack([["demo.gdc", script()]]));
  assert.match((await search("demo")).content[0].text, /^PASS:/);
  const rows = Array.from({ length: 1301 }, (_, i) => i % 7 ? "界" + i : "");
  const huge = "界".repeat(11000);
  writeFileSync(path, pack([
    ["rows.tscn", rows.join("\r\n")],
    ["wide.gd", "match\n" + huge + "\nend"],
    ["localization/zh.po", 'msgid "match"\nmsgstr "' + huge + '"'],
    ["bad.gdc", "invalid"],
    ...Array.from({ length: 700 }, (_, i) => ["demo" + i + "界".repeat(30) + ".gd", "x"]),
  ]));
  const combined = [];
  for (let offset = 1; offset !== null;) {
    const response = await execute({ action: "read", path: "rows.tscn", limit: 600, offset });
    const lines = response.content[0].text.split("\n").slice(2);
    offset = response.details.nextOffset;
    if (offset) assert.equal(lines.pop(), "More results: offset=" + offset);
    assert.equal(lines.length, Math.min(600, rows.length - combined.length));
    combined.push(...lines);
  }
  assert.deepEqual(combined, rows);
  const partialPage = await execute({ ...valid, limit: 500 });
  const text = partialPage.content[0].text;
  assert.ok(Buffer.byteLength(text) <= 32768);
  const count = text.split("\n").filter(line => line.startsWith("res://")).length;
  assert.equal(partialPage.details.nextOffset, count + 1);
  assert.ok(text.includes("More results: offset=" + (count + 1)));
  assert.match(text, /PARTIAL:.*NEXT: Check the listed entries/s);
  assert.match(await output({ action: "read", path: "wide.gd", offset: 2 }), /RECORD_TOO_LARGE: Source line 2 .*\nNEXT: Use offset=3/);
  const wideSearch = { action: "search", path: "wide.gd", query: "match" };
  assert.match(await output(wideSearch), /Search result 1 .*\nNEXT: Retry with context=0\./);
  assert.match(await output({ ...wideSearch, context: 0 }), /> 1 \| match/);
  const translation = await output({ action: "translate", query: "match" });
  assert.match(translation, /RECORD_TOO_LARGE: Translation entry 1/);
  assert.doesNotMatch(translation, /offset=|More results/);
  const reader = join(root, "tools/inspect-game/query.mjs");
  const original = readFileSync(reader, "utf8");
  for (const version of ["A", "B"]) {
    writeFileSync(reader, original.replace("const source = basename(target);", 'const source = "' + version + '-" + process.pid;'));
    const response = await read("wide.gd");
    const firstLine = response.content[0].text.split("\n")[0];
    assert.match(firstLine, new RegExp("^PASS: " + version + "-[0-9]+$"));
    assert.notEqual(Number(firstLine.split("-")[1]), process.pid);
  }
  writeFileSync(join(root, "tools/inspect-game/query.mjs"), 'throw new Error("fixture failure");');
  await assert.rejects(search("demo"), /^Error: PACK_READER_ERROR: fixture failure$/);
});

test("reject unknown tokenizer versions and truncated exported resources", () => {
  const bytes = script();
  bytes.writeUInt32LE(102, 4);
  assert.throws(() => scriptLines(bytes), /version/);
  assert.throws(
    () => resourceFields(resource().subarray(0, 20)),
    /bounds|Truncated/,
  );
});
