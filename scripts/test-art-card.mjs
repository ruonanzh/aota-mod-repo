import assert from "node:assert/strict";
import test from "node:test";
import { decodePng, encodePng } from "../.pi/lib/art-png.ts";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const script = fileURLToPath(
  new URL("../tools/art-card/render.mjs", import.meta.url),
);
const sample = readFileSync(
  new URL(
    "../reference/art-samples/upgrade-leader/chivalry.png",
    import.meta.url,
  ),
);

test("a delivered card embeds the original render, native icons, reference, full palette and escaped player text", (t) => {
  const root = mkdtempSync(join(tmpdir(), "aota-card-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const job = "your_mods/sample/.preview/static-art-captain";
  mkdirSync(join(root, job), { recursive: true });
  for (const file of ["asset.png", "style.png", "raw.png"])
    writeFileSync(join(root, job, file), sample);
  writeFileSync(
    join(root, job, "result.json"),
    JSON.stringify({
      recipe: { type: "upgrade", reference: "CHIVALRY", palette: ["#123456"] },
      check: { ok: true },
    }),
  );
  const args = [
    script,
    "--job",
    job,
    "--name",
    "海港 <test>",
    "--effect",
    "保护搭档",
  ];
  execFileSync(process.execPath, args, { cwd: root });
  const html = readFileSync(
    join(root, job, "design-card.modpage.html"),
    "utf8",
  );
  assert(html.includes("海港 &lt;test&gt;") && html.includes("保护搭档"));
  assert(html.includes("#123456") && html.includes("骑士精神"));
  assert.match(html, /width="24" height="24"/);
  assert.match(html, /width="192" height="192"/);
  assert(html.includes(sample.toString("base64")));
  assert.doesNotMatch(html, /<section class="suggestions"/);
  const cardPath = join(root, job, "design-card.modpage.html");
  for (const [lang, title] of [
    ["zh", "修改建议"],
    ["en", "Suggested changes"],
  ]) {
    execFileSync(
      process.execPath,
      [
        ...args,
        "--lang",
        lang,
        "--suggestion",
        "  Keep <blue> & silver.  ",
        "--suggestion",
        " ",
        "--suggestion",
        "Enlarge the emblem.",
      ],
      { cwd: root },
    );
    const card = readFileSync(cardPath, "utf8");
    assert(card.includes("<h2>" + title + "</h2>"));
    assert(
      card.includes(
        "<ol><li>Keep &lt;blue&gt; &amp; silver.</li><li>Enlarge the emblem.</li></ol>",
      ),
    );
  }
  execFileSync(process.execPath, [...args, "--suggestion", "   "], {
    cwd: root,
  });
  assert.doesNotMatch(
    readFileSync(cardPath, "utf8"),
    /<section class="suggestions"/,
  );
  // Reprocessing a cutout must still show the original generated image on the card.
  unlinkSync(join(root, job, "raw.png"));
  unlinkSync(join(root, job, "style.png"));
  const originalPath = "your_mods/sample/.preview/original.png";
  const original = readFileSync(
    new URL(
      "../reference/art-samples/scroll-champion/spell_guard.png",
      import.meta.url,
    ),
  );
  writeFileSync(join(root, originalPath), original);
  assert.throws(
    () => execFileSync(process.execPath, args, { cwd: root, stdio: "pipe" }),
    /Use --raw/,
  );
  execFileSync(process.execPath, [...args, "--raw", originalPath], {
    cwd: root,
  });
  const reprocessed = readFileSync(
    join(root, job, "design-card.modpage.html"),
    "utf8",
  );
  assert(reprocessed.includes(original.toString("base64")));
  assert(reprocessed.includes(sample.toString("base64")));
});

test("Scroll card compares both mounted icons at native size and integer zoom and measures the actual asset", (t) => {
  const root = mkdtempSync(join(tmpdir(), "aota-scroll-card-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const job = "your_mods/sample/.preview/static-art-guard";
  mkdirSync(join(root, job), { recursive: true });
  const guard = readFileSync(
    new URL(
      "../reference/art-samples/scroll-champion/spell_guard.png",
      import.meta.url,
    ),
  );
  const aegis = readFileSync(
    new URL(
      "../reference/art-samples/scroll-champion/spell_aegis.png",
      import.meta.url,
    ),
  );
  writeFileSync(join(root, job, "raw.png"), guard);
  writeFileSync(join(root, job, "asset.png"), aegis);
  writeFileSync(
    join(root, job, "result.json"),
    JSON.stringify({
      recipe: {
        type: "scroll",
        reference: "SPELL_GUARD",
        palette: ["#123456"],
      },
      check: { clippedPixels: 0 },
    }),
  );
  execFileSync(
    process.execPath,
    [
      script,
      "--job",
      job,
      "--name",
      "Guard",
      "--effect",
      "Protect",
      "--lang",
      "en",
    ],
    { cwd: root },
  );
  const html = readFileSync(
    join(root, job, "design-card.modpage.html"),
    "utf8",
  );
  assert.match(html, /Finished icon on the game Scroll/);
  assert.match(html, /Original icon on the game Scroll/);
  assert.match(html, /Clipped pixels in the finished icon[^<]*8/);
  assert.match(html, /width="54" height="54"/);
  assert.match(html, /width="216" height="216"/);
});

test("common Scroll cards show all visible output colors or the palette saved by an older task", (t) => {
  const root = mkdtempSync(join(tmpdir(), "aota-common-card-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const job = "your_mods/sample/.preview/static-art-sacrifice";
  const dir = join(root, job);
  mkdirSync(dir, { recursive: true });
  const sample = readFileSync(
    new URL(
      "../reference/art-samples/scroll-common/spell_sacrifice_1.png",
      import.meta.url,
    ),
  );
  const { rgba } = decodePng(sample);
  const visible = new Set();
  for (let at = 0; at < rgba.length; at += 4) {
    if (rgba[at + 3]) {
      rgba[at] = at % 251;
      visible.add("#" + rgba.toString("hex", at, at + 3).toUpperCase());
    } else {
      rgba.set([1, 2, 3], at);
    }
  }
  assert(visible.size > 64);
  writeFileSync(
    join(dir, "asset.png"),
    encodePng({ width: 48, height: 48, rgba }),
  );
  writeFileSync(join(dir, "raw.png"), sample);
  for (const palette of [undefined, ["#654321"]]) {
    writeFileSync(
      join(dir, "result.json"),
      JSON.stringify({
        recipe: { type: "scroll", reference: "SPELL_SACRIFICE_1", palette },
      }),
    );
    execFileSync(
      process.execPath,
      [script, "--job", job, "--name", "献祭", "--effect", "测试"],
      { cwd: root },
    );
    const html = readFileSync(join(dir, "design-card.modpage.html"), "utf8");
    assert(html.includes(palette ? "角色色板" : "成品用色"));
    assert.deepEqual(
      new Set(
        Array.from(
          html.matchAll(/<\/span>(#[A-F0-9]{6})<\/code>/g),
          (m) => m[1],
        ),
      ),
      palette ? new Set(palette) : visible,
    );
    assert(html.includes("成品被裁像素 · 0"));
  }
});

test("Zodiac Move card shows the complete icons and both real normal button mounts", (t) => {
  const root = mkdtempSync(join(tmpdir(), "aota-zodiac-move-card-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const job = "your_mods/sample/.preview/static-art-spear";
  const dir = join(root, job);
  mkdirSync(dir, { recursive: true });
  const stock = readFileSync(
    new URL(
      "../reference/art-samples/zodiac-move/skill_heavens_spear.png",
      import.meta.url,
    ),
  );
  const plate = decodePng(
    readFileSync(
      new URL(
        "../reference/art-samples/hud-frame/216-54-54-54.png",
        import.meta.url,
      ),
    ),
  );
  const rgba = Buffer.alloc(48 * 48 * 4);
  const color = [228, 124, 50, 255];
  for (const x of [5, 6]) rgba.set(color, 4 * (24 * 48 + x));
  const asset = encodePng({ width: 48, height: 48, rgba });
  writeFileSync(join(dir, "raw.png"), asset);
  writeFileSync(join(dir, "asset.png"), asset);
  writeFileSync(
    join(dir, "result.json"),
    JSON.stringify({
      recipe: {
        type: "zodiac_move",
        reference: "SKILL_HEAVENS_SPEAR",
        palette: ["#e47c32"],
      },
    }),
  );
  const args = [
    script,
    "--job",
    job,
    "--name",
    "Spears",
    "--effect",
    "Pierce",
    "--lang",
    "en",
  ];
  execFileSync(process.execPath, [...args, "--draft"], { cwd: root });
  assert.equal(existsSync(join(dir, "design-card.modpage.html")), false);
  assert.match(
    readFileSync(join(dir, "design-card.draft.modpage.html"), "utf8"),
    /normal Zodiac Move button/,
  );
  execFileSync(process.execPath, args, { cwd: root });
  const html = readFileSync(join(dir, "design-card.modpage.html"), "utf8");
  function fromAlt(alt, size) {
    const match = html.match(
      new RegExp(
        `data:image/png;base64,([^"]+)" width="${size}" height="${size}" alt="${alt}"`,
      ),
    );
    assert(match, `${alt} at ${size} px`);
    return Buffer.from(match[1], "base64");
  }
  assert.deepEqual(fromAlt("Finished icon", 48), asset);
  assert.deepEqual(fromAlt("Original · SKILL_HEAVENS_SPEAR", 48), stock);
  const finished = "Finished icon on the normal Zodiac Move button";
  const original = "Original icon on the normal Zodiac Move button";
  const mounted = decodePng(fromAlt(finished, 54));
  const mountedStock = decodePng(fromAlt(original, 54));
  for (const title of [finished, original])
    assert.deepEqual(fromAlt(title, 54), fromAlt(title, 216));
  const plateWithIcon = Buffer.from(plate.rgba);
  plateWithIcon.set(color, 4 * (27 * 54 + 9));
  assert.deepEqual(mounted.rgba, plateWithIcon);
  assert.notDeepEqual(mounted.rgba, mountedStock.rgba);
  assert.match(html, /Clipped pixels · Finished 1 · Original 142/);
  assert.match(html, /Zodiac palette/);
});

test("battle review cards preserve the starting frame and each cumulative action review", (t) => {
  const root = mkdtempSync(join(tmpdir(), "aota-battle-review-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const render = fileURLToPath(new URL("../tools/art-card/render-battle-review.mjs", import.meta.url));
  const preview = "your_mods/sample/.preview";
  const pose = preview + "/static-pose-first";
  const dash = preview + "/single-battle-frame-dash";
  const guard = preview + "/single-battle-frame-guard";
  const firstFrame = pose + "/raw.png";
  const palette = ["#123456"];
  const file = (relative, bytes) => writeFileSync(join(root, relative), bytes);
  const receipt = (job, name, data) => file(`${job}/${name}.json`, JSON.stringify(data));
  const card = (job) => readFileSync(join(root, job, "design-card.modpage.html"), "utf8");
  const raw = encodePng({ width: 1200, height: 1020, rgba: Buffer.alloc(1200 * 1020 * 4) });
  const asset = encodePng({ width: 80, height: 68, rgba: Buffer.alloc(80 * 68 * 4) });
  for (const job of [pose, dash, guard]) {
    mkdirSync(join(root, job), { recursive: true });
    file(`${job}/asset.png`, asset);
  }
  const concept = preview + "/concept.png";
  file(concept, sample);
  file(firstFrame, raw);
  file(`${pose}/preview.png`, asset);
  receipt(pose, "request", { references: ["Bastion.png", concept], palette });
  file(`${dash}/raw.png`, raw);
  receipt(dash, "request", { references: [firstFrame], clip: "dash_forward", palette });
  file(preview + "/revised.png", raw);
  receipt(guard, "process", { firstFrame: preview + "/revised.png", source: `${dash}/raw.png`, clip: "mitigate_forward", palette: ["#654321"], addedColors: ["#14a0ff"] });
  const run = (...args) => execFileSync(process.execPath, [render, "--name", "Lamp <Keeper>", ...args],
    { cwd: root, stdio: "pipe", encoding: "utf8" }).trim();

  assert.equal(run("--job", pose), `${pose}/design-card.modpage.html`);
  assert.match(card(pose), /Lamp &lt;Keeper&gt;.*起始帧/s);
  assert.match(card(pose), /1200 × 1020/);
  assert.match(card(pose), /80 × 68/);
  assert.match(card(pose), /角色设计稿/);
  assert.doesNotMatch(card(pose), /<section class="suggestions"/);
  assert.equal(run("--job", dash), `${dash}/design-card.modpage.html`);
  const earlier = card(dash);
  assert.match(earlier, /data-clip="dash_forward"/);
  assert.doesNotMatch(earlier, /data-clip="mitigate_forward"/);
  assert.equal(run("--job", dash, "--job", guard, "--lang", "en", "--suggestion", "Raise <shield> & hold."),
    `${guard}/design-card.modpage.html`);
  const later = card(guard);
  assert.match(later, /#123456/);
  assert.match(later, /#654321/);
  assert.doesNotMatch(earlier, /动画新增颜色/);
  assert.equal(later.match(/Additional clip colors/g).length, 1);
  assert.match(later, /data-clip="mitigate_forward"[\s\S]*Additional clip colors[\s\S]*#14A0FF/);
  assert.equal(later.match(/class="setup"/g).length, 2);
  assert.match(later, /data-clip="dash_forward"/);
  assert.match(later, /data-clip="mitigate_forward"/);
  assert.match(later, /Suggested changes[\s\S]*Raise &lt;shield&gt; &amp; hold\./);
  assert.equal(card(dash), earlier);
  assert.throws(() => run("--job", pose, "--job", guard), /INVALID_BATTLE_REVIEW_JOBS/);
});

test("eight-frame card compares the same-slot Bastion animation and preserves a reviewed release index", (t) => {
  const root = mkdtempSync(join(tmpdir(), "aota-clip-card-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const job = "your_mods/sample/.preview/battle-video-release_forward-test";
  mkdirSync(join(root, job), { recursive: true });
  const file = (name, bytes) => writeFileSync(join(root, job, name), bytes);
  const png = encodePng({ width: 80, height: 68, rgba: Buffer.alloc(80 * 68 * 4) });
  const frames = Array.from({ length: 8 }, (_, i) => `${job}/frame-0${i+1}.png`);
  for (const frame of frames) writeFileSync(join(root, frame), png);
  file("preview.apng", png); file("source.mp4", Buffer.from("fixture"));
  file("approved.png", encodePng({width:1200,height:1020,rgba:Buffer.alloc(1200*1020*4)}));
  file("process.json", JSON.stringify({kind:"battle-video",version:1,clip:"release_forward",firstFrame:job+"/approved.png",palette:["#123456"],
    frames, frameSize:[80,68], preview:job+"/preview.apng", raw:job+"/source.mp4", sampledFrames:[0,12,24,36,48,60,72,84], tailFrame:96,
    fps:8, playbackSeconds:1}));
  file("release-register.json", JSON.stringify({kind:"battle-video-release-register",version:1,clip:"release_forward",releaseRegisterFrame:4}));
  const render = fileURLToPath(new URL("../tools/art-card/render-battle-clip.mjs", import.meta.url));
  execFileSync(process.execPath, [render,"--job",job,"--name","Lamp <Keeper>","--lang","en","--suggestion","Keep <shield>"], {cwd:root,stdio:"pipe"});
  const card = readFileSync(join(root,job,"design-card.modpage.html"),"utf8");
  assert.equal((card.match(/data-export-frame=/g) ?? []).length,8);
  assert.match(card,/Lamp &lt;Keeper&gt;/);
  assert.match(card,/Frame 5 · index 4 · source 48 · Release cue/);
  assert.match(card,/1-second playback/);
  assert.doesNotMatch(card, /Additional clip colors/);
  assert.match(card,/Original Bastion \(matched duration\)/);
  assert.match(card,/Keep &lt;shield&gt;/);
  file("first-frame.png", readFileSync(join(root, job, "approved.png")));
  unlinkSync(join(root, job, "approved.png"));
  execFileSync(process.execPath, [render,"--job",job,"--name","Lamp <Keeper>","--lang","en","--suggestion","Keep <shield>"], {cwd:root,stdio:"pipe"});
  assert.equal(readFileSync(join(root, job, "design-card.modpage.html"), "utf8"), card);
  const receipt = JSON.parse(readFileSync(join(root, job, "process.json")));
  file("process.json", JSON.stringify({ ...receipt, addedColors: ["#ffc524"] }));
  for (const index of [5, 4]) {
    file("design-card.modpage.html", card + '<script id="pi-page-feedback" type="application/json">{"comments":["old note"]}</script>');
    file("release-register.json", JSON.stringify({
      kind: "battle-video-release-register", version: 1, clip: "release_forward", releaseRegisterFrame: index,
    }));
    execFileSync(process.execPath, [render, "--job", job, "--name", "Lamp", "--lang", "en"], { cwd: root, stdio: "pipe" });
    const updated = readFileSync(join(root, job, "design-card.modpage.html"), "utf8");
    assert.match(updated, /Champion palette.*#123456.*Additional clip colors.*#FFC524/s);
    assert.doesNotMatch(updated, /pi-page-feedback|old note|Keep &lt;shield&gt;/);
    assert.ok(updated.includes(`Frame ${index + 1} · index ${index} · source ${index * 12} · Release cue`));
    assert.equal((updated.match(/<figcaption>[^<]*Release cue/g) ?? []).length, 1);
  }
});
