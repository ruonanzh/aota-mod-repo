import { test } from "node:test";
import assert from "node:assert/strict";
import { addMissingLaunchOption } from "../.pi/lib/runtime-steam.ts";

const nested = text => `"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" { ${text} } } } } }`;
const option = '"/Steam Library/Attack of the Astrals/GDPatchLauncher.app" %command%';
test("add the launcher only in this app's existing section", () => {
  for (const fields of ['"LastPlayed" "1"', '"LaunchOptions" ""']) {
    const before = nested(`"999" { "LaunchOptions" "other" } "3991790" { ${fields} }`);
    const after = addMissingLaunchOption(before, "3991790", option);
    assert.ok(after.includes(JSON.stringify(option)));
    assert.ok(after.includes('"999" { "LaunchOptions" "other" }'));
    assert.equal(addMissingLaunchOption(after, "3991790", option), undefined);
  }
});
test("preserve existing options, ambiguous accounts and incomplete data", () => {
  for (const source of [
    nested('"3991790" { "LaunchOptions" "-windowed" }'),
    nested('"3991790" {} "3991790" {}'),
    nested('"999" {}'),
    nested('"3991790" { "LaunchOptions" "" "LaunchOptions" "-v" }'),
    nested('"3991790" { "LaunchOptions" { } }'),
    '"UserLocalConfigStore" {',
  ]) {
    assert.equal(addMissingLaunchOption(source,"3991790",option),undefined);
  }
});
