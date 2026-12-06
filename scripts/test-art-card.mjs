import assert from "node:assert/strict";
import test from "node:test";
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
