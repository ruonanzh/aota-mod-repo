---
name: 2d-zodiac-portrait
description: Create a Zodiac concept, transparent portrait, shared palette and 16-pixel symbol for Attack of the Astrals.
---

# Zodiac portrait

Use this skill for new Zodiac artwork or a requested redesign. For a specification question, give the slot, native dimensions and a matching original sample. For a mod change, follow [mod-creator](../mod-creator/SKILL.md) and work in the bound mod directory.

| Deliverable | Size or file | Game slot or purpose |
| --- | --- | --- |
| Approved concept | Full generated or supplied size | Design reference |
| Zodiac portrait | Native width and height of the selected original | `GameSummon.icon_large` |
| Zodiac symbol | 16 × 16 PNG | `GameSummon.icon_16x16` |
| Zodiac palette | `palette.gpl` | Shared GIMP Palette for the Zodiac and its [Move icons](../2d-zodiac-move/SKILL.md) |

See the [texture measurements](../../../docs/zodiacs.md#texture-slots) and [original art samples](../../../reference/art-samples/README.md#zodiacs-and-shared-controls).

## Choose the original

1. Call `generate_2d_asset` with `action=refs` and `type=zodiac_portrait`.
2. Open an original whose silhouette, materials or shading suit the player's subject. Record its `id` and `size`.
3. Copy a player attachment into `.preview/` in the bound mod directory. Keep its filename and format.

| Example original | ID | Native size | Shape to study |
| --- | --- | --- | --- |
| [Focus](../../../reference/art-samples/zodiac-portrait/summon_focus.png) | `SUMMON_FOCUS` | 100 × 128 | A coil with deliberate openings |
| [Grace](../../../reference/art-samples/zodiac-portrait/summon_grace.png) | `SUMMON_GRACE` | 102 × 128 | A winged figure with a tall silhouette |
| [Greed](../../../reference/art-samples/zodiac-portrait/summon_greed.png) | `SUMMON_GREED` | 88 × 111 | A floating eye with separate orbs |

## Establish the concept

If the player explicitly approves a supplied PNG for both the portrait and symbol, use that exact file. Otherwise generate a concept from the player's description, reference image or both. Pass the chosen original ID as `styleRef`. The tool sends an enlarged original as image 1. If supplied, pass the workspace-relative path of the copied attachment as `playerRef`. The tool sends it as image 2.

The tool sends `aspect_ratio: "3:4"` and `background: "opaque"`. Inspect solid forms and their shadows for unintended transparency before showing the concept.

**Subject prompt.** Describe the Zodiac's form, colors, pose and identifying features in English. Choose a view that shows the subject's silhouette and defining features. If you send image 2, say what to keep and what to change.

Example subject only. Replace it with the player's Zodiac.

```text
Draw Dusk Moth with violet wings, silver crescent markings and two dark antennae. Show both wings spread wide.
```

If the prompt uses image 2, add this sentence after the subject and before the fixed text.

```text
Keep the subject's colors from image 2 except where the description specifies a color change.
```

**Fixed prompt.** Append this text verbatim after the subject and any image 2 instruction.

```text
Draw a game pixel-art portrait. Match the pixel scale of image 1. Group light and shadow into a few broad, connected shapes. Use small highlights sparingly. Keep the full silhouette inside the portrait area. Paint solid forms and their shadows with opaque colors.
```

Example call for a text brief. Replace the subject, original ID and preview name with the player's inputs. Use the actual bound mod directory in every call.

```json
{
  "action": "generate",
  "type": "zodiac_concept",
  "modDir": "your_mods/dusk_moth",
  "name": "dusk_moth_concept_v1",
  "styleRef": "SUMMON_GRACE",
  "prompt": "Draw Dusk Moth with violet wings, silver crescent markings and two dark antennae. Show both wings spread wide.\n\nDraw a game pixel-art portrait. Match the pixel scale of image 1. Group light and shadow into a few broad, connected shapes. Use small highlights sparingly. Keep the full silhouette inside the portrait area. Paint solid forms and their shadows with opaque colors."
}
```

1. Open the full-size PNG returned at `path`. Check the silhouette, identifying features and solid forms.
2. Show the full concept in chat with its preview name. If you show several versions, label each one.
3. Ask which exact PNG to use for the portrait, symbol and palette. End the turn and wait for explicit approval.
4. If the player approves a particular PNG for the set, record its path, original ID and identifying features under `.preview/`.
5. If the player requests a revision, use a fresh preview name and ask for approval of the new PNG.

For a targeted concept revision, pass the current concept PNG as `playerRef` and describe the requested changes to image 2. For a fresh interpretation, return to the original inputs and apply the updated brief. Use `taskId` with the same preview name to retrieve the same generation.

## Process the portrait and export the palette

1. Open the exact approved concept. Choose a crop that preserves its silhouette and identifying features.
2. For the original's native size `w × h`, use an in-bounds crop `[x, y, w*k, h*k]` with a positive integer `k`.
3. Call `action=process` with `type=zodiac_portrait`, the original `reference`, the approved PNG as `source`, and the measured `crop`.
4. If the player supplied a GIMP Palette, pass it as `palette`. Otherwise let the tool derive the visible colors.
5. Open `path` and record the exported `palettePath`. Use that same palette for the symbol and Zodiac Move icons.
6. Compare the portrait with the selected original at native size. Inspect it on light and dark backgrounds.
7. Run `action=check` with `type=zodiac_portrait`, the same `reference`, the finished PNG as `source`, and the exported `palette`.

Require the selected native size, visible pixels, four transparent corners and palette compliance. Check that the background is transparent and solid surfaces stay opaque over both backgrounds. Inspect openings and shadowed areas for unwanted holes or residue.

If the first portrait needs a different crop or background cleanup, show it and propose the correction. Wait for approval before processing it again.

Example crop for a 102 × 128 original and a sufficiently large approved PNG. Measure the origin and scale on the actual concept.

```json
{
  "action": "process",
  "type": "zodiac_portrait",
  "modDir": "your_mods/dusk_moth",
  "name": "dusk_moth_portrait_v1",
  "reference": "SUMMON_GRACE",
  "source": "your_mods/dusk_moth/.preview/concept-art-dusk_moth_concept_v1/raw.png",
  "crop": [66, 128, 1020, 1280]
}
```

## Derive the 16 × 16 symbol

1. Call `action=refs` with `type=zodiac_symbol`. Open an original symbol with similar framing or a similar identifying feature.
2. Start with the whole finished portrait. The tool fits it proportionally on a transparent square for pixel reduction.
3. If the original symbol isolates one feature, choose an initial crop around the equivalent feature when it reads better.
4. Call `action=process` with `type=zodiac_symbol`, the portrait as `source`, the original symbol `reference` and the shared `palette`.
5. Let the tool reduce the source and draw the pure black outline. Keep the PNG free of manual edits.
6. Run `action=check` with `type=zodiac_symbol`, the first PNG as `source` and the shared palette.

Example first pass using the whole finished portrait. To use a feature crop on the first pass, add its measured `[x, y, width, height]` as `crop`.

```json
{
  "action": "process",
  "type": "zodiac_symbol",
  "modDir": "your_mods/dusk_moth",
  "name": "dusk_moth_symbol_v1",
  "reference": "SUMMON_GRACE",
  "source": "your_mods/dusk_moth/.preview/static-art-dusk_moth_portrait_v1/asset.png",
  "palette": "your_mods/dusk_moth/.preview/static-art-dusk_moth_portrait_v1/palette.gpl"
}
```

Check for 16 × 16 dimensions, binary alpha, visible pixels, transparent space and a pure black outline. Check that the remaining visible colors come from the shared palette.

Inspect the native comparison at `comparison` and the enlarged comparison at `preview`. Compare the silhouettes, identifying features and visible pixel counts. Use the original's count as a framing guide. Show the 8× comparison in chat. Use the exact first PNG as the deliverable. If the first PNG fails or you suggest a visual change, show it with the reason and a proposed correction. Wait for the player's approval before editing, reprocessing or regenerating it. Keep the first PNG. Use a fresh preview name and repeat the checks and comparison for an approved revision.

## Bind the game textures

When integration is requested, follow [Package and bind a PNG](../2d-art/SKILL.md#package-and-bind-a-png). Bind the finished portrait and symbol to the intended `GameSummon` fields above. Keep an existing Zodiac's ID for a redesign. Keep the concept, palette and comparisons in `.preview/`.

Run `validate_mod` and the [isolated game test](../mod-creator/SKILL.md#test-the-mod-headlessly). Check the portrait in the Codex, reward reveal and casting entrance. Check the symbol in its Codex tab and action panel. Check an unaffected original. For a new Zodiac, follow the [registration and Codex guidance](../../../docs/zodiacs.md#making-a-mod).
