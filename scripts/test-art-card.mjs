import assert from "node:assert/strict";
import test from "node:test";
import { decodePng, encodePng } from "../.pi/lib/art-png.ts";
import {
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
  // Reprocessing a cutout must still show the original Meshy image on the card.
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
