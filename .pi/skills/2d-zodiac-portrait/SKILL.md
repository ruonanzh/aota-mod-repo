---
name: 2d-zodiac-portrait
description: Read the mod-creator skill before opening this skill. Create a Zodiac concept, transparent portrait, shared palette and 16-pixel symbol for Attack of the Astrals.
---

# Zodiac portrait

Read [mod-creator](../mod-creator/SKILL.md) first.

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

Use this skill for new Zodiac artwork or a requested redesign. For a specification question, give the slot, native dimensions and a matching original sample. For a mod change, follow [mod-creator](../mod-creator/SKILL.md) and work in the bound mod directory.

| Deliverable | Size or file | Game slot or purpose |
| --- | --- | --- |
| Approved concept | Full generated or supplied size | Design reference |
| Zodiac portrait | Native width and height of the selected original | `GameSummon.icon_large` |
| Zodiac symbol | 16 × 16 PNG | `GameSummon.icon_16x16` |
| Zodiac palette | `palette.gpl` | Shared GIMP Palette for the Zodiac and its [Move icons](../2d-zodiac-move/SKILL.md) |

See the [texture measurements](../../../docs/zodiacs.md#texture-slots) and [original art samples](../../../reference/art-samples/README.md#zodiacs-and-shared-controls).

## Fill in the examples

Replace every value in angle brackets before calling a tool. Use workspace-relative paths.

| Placeholder | Value |
| --- | --- |
| `your_mods/<mod_directory_name>` | The bound mod directory |
| `<selected_zodiac_id>` | The original ID selected from the `zodiac_portrait` references |
| `<selected_zodiac_symbol_id>` | The original ID selected from the `zodiac_symbol` references |
| `<player_reference_image>` | The player's attachment filename with its original extension |
| `<approved_concept_png>` | The exact concept PNG that the player approved |
| `<concept_preview_name>`, `<portrait_preview_name>`, `<symbol_preview_name>` | A fresh name for each preview |
| `<portrait_png>`, `<symbol_png>` | The corresponding PNG at the process call's `path` |
| `<palette_gpl>` | The portrait process call's `palettePath` |
| `<mod_id>` | The ID in the mod manifest |
| `<zodiac_art_probe_gd>` | The workspace-relative path to the game probe in the bound mod's `.preview/` directory |

## 1. Establish the concept

### Choose the original

1. Call `generate_2d_asset` with `action=refs` and `type=zodiac_portrait`.
2. Open an original whose silhouette, materials or shading suit the player's subject. Record its `id` and `size`.
3. Copy a player attachment to `your_mods/<mod_directory_name>/.preview/<player_reference_image>`. Keep its filename and format.

| Example original | ID | Native size | Shape to study |
| --- | --- | --- | --- |
| [Focus](../../../reference/art-samples/zodiac-portrait/summon_focus.png) | `SUMMON_FOCUS` | 100 × 128 | A coil with deliberate openings |
| [Grace](../../../reference/art-samples/zodiac-portrait/summon_grace.png) | `SUMMON_GRACE` | 102 × 128 | A winged figure with a tall silhouette |
| [Greed](../../../reference/art-samples/zodiac-portrait/summon_greed.png) | `SUMMON_GREED` | 88 × 111 | A floating eye with separate orbs |

### Build the concept prompt

If the player explicitly approves a supplied PNG for both the portrait and symbol, use that exact file. Otherwise generate a concept from the player's description, reference image or both. Pass the chosen original ID as `styleRef`. The tool sends an enlarged original as image 1. If supplied, pass the workspace-relative path of the copied attachment as `playerRef`. The tool sends it as image 2.

The tool sends `aspect_ratio: "3:4"` and `background: "opaque"`. Inspect solid forms and their shadows for unintended transparency before showing the concept.

**Subject prompt.** Describe the Zodiac's form, colors and defining features in English. Choose a view that shows its full silhouette.

- For text only, use the player's description.
- For an attachment only, use `Use the subject from image 2.`
- For text and an attachment, say which features to keep and what the player wants to change.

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

**Example call — description only.** Replace the example subject and placeholders. Join the subject and fixed prompt with a blank line.

```json
{
  "action": "generate",
  "type": "zodiac_concept",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<concept_preview_name>",
  "styleRef": "<selected_zodiac_id>",
  "prompt": "Draw Dusk Moth with violet wings, silver crescent markings and two dark antennae. Show both wings spread wide.\n\nDraw a game pixel-art portrait. Match the pixel scale of image 1. Group light and shadow into a few broad, connected shapes. Use small highlights sparingly. Keep the full silhouette inside the portrait area. Paint solid forms and their shadows with opaque colors."
}
```

**Example call — description and player reference.** Replace the subject and placeholders. For a player image alone, use the subject given above for that case.

```json
{
  "action": "generate",
  "type": "zodiac_concept",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<concept_preview_name>",
  "styleRef": "<selected_zodiac_id>",
  "playerRef": "your_mods/<mod_directory_name>/.preview/<player_reference_image>",
  "prompt": "Keep the wing markings and antennae from image 2. Change the wing tips to indigo. Keep the subject's colors from image 2 except where the description specifies a color change.\n\nDraw a game pixel-art portrait. Match the pixel scale of image 1. Group light and shadow into a few broad, connected shapes. Use small highlights sparingly. Keep the full silhouette inside the portrait area. Paint solid forms and their shadows with opaque colors."
}
```

### Confirm the concept before making game art

1. Open the full-size PNG returned at `path`. Check the silhouette, identifying features and solid forms.
2. Show the full concept in chat with its preview name. If you show several versions, label each one.
3. Ask which exact PNG to use for the portrait, symbol and palette. End the turn and wait for explicit approval.
4. If the player approves a particular PNG for the set, record its path, original ID and identifying features under `.preview/`.
5. If the player requests a revision, use a fresh preview name and ask for approval of the new PNG.

### Revise or regenerate the concept

For a targeted concept revision, pass the current concept PNG as `playerRef` and describe the requested changes to image 2. For a fresh interpretation, return to the original inputs and apply the updated brief. Use `taskId` with the same preview name to retrieve the same generation.

## 2. Process the portrait and export the palette

1. Open the exact approved concept. Choose a crop that preserves its silhouette and identifying features.
2. For the original's native size `w × h`, use an in-bounds crop `[x, y, w*k, h*k]` with a positive integer `k`.
3. Call `action=process` with `type=zodiac_portrait`, the original `reference`, the approved PNG as `source`, and the measured `crop`.
4. If the player supplied a GIMP Palette, pass it as `palette`. Otherwise let the tool derive the visible colors.
5. Open `path` and record the exported `palettePath`. Use that same palette for the symbol and Zodiac Move icons.
6. Compare the portrait with the selected original at native size. Inspect it on light and dark backgrounds.
7. Run the [portrait check](#check-each-game-image) before using the portrait for the symbol.

Require the selected native size, visible pixels, four transparent corners and palette compliance. Check that the background is transparent and solid surfaces stay opaque over both backgrounds. Inspect openings and shadowed areas for unwanted holes or residue.

If the first portrait needs a different crop or background cleanup, show it and propose the correction. Wait for approval before processing it again.

Example crop for a 102 × 128 original and a sufficiently large approved PNG. Measure the origin and scale on the actual concept.

```json
{
  "action": "process",
  "type": "zodiac_portrait",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<portrait_preview_name>",
  "reference": "<selected_zodiac_id>",
  "source": "<approved_concept_png>",
  "crop": [66, 128, 1020, 1280]
}
```

## 3. Derive the 16 × 16 symbol

1. Call `action=refs` with `type=zodiac_symbol`. Open an original symbol with similar framing or a similar identifying feature.
2. Start with the whole finished portrait. The tool fits it proportionally on a transparent square for pixel reduction.
3. If the original symbol isolates one feature, choose an initial crop around the equivalent feature when it reads better.
4. Call `action=process` with `type=zodiac_symbol`, the portrait as `source`, the original symbol `reference` and the shared `palette`.
5. Let the tool reduce the source and draw the pure black outline. Keep the PNG free of manual edits.
6. Run the [symbol check](#check-each-game-image) on the first PNG.

Example first pass using the whole finished portrait. To use a feature crop on the first pass, add its measured `[x, y, width, height]` as `crop`.

```json
{
  "action": "process",
  "type": "zodiac_symbol",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<symbol_preview_name>",
  "reference": "<selected_zodiac_symbol_id>",
  "source": "<portrait_png>",
  "palette": "<palette_gpl>"
}
```

Check for 16 × 16 dimensions, binary alpha, visible pixels, transparent space and a pure black outline. Check that the remaining visible colors come from the shared palette.

Inspect the native comparison at `comparison` and the enlarged comparison at `preview`. Compare the silhouettes, identifying features and visible pixel counts. Use the original's count as a framing guide. Show the 8× comparison in chat. Use the exact first PNG as the deliverable. If the first PNG fails or you suggest a visual change, show it with the reason and a proposed correction. Wait for the player's approval before editing, reprocessing or regenerating it. Keep the first PNG. Use a fresh preview name and repeat the checks and comparison for an approved revision.

## Check each game image

**Example portrait check.** Use the same original ID as the process call and the exported palette.

```json
{
  "action": "check",
  "type": "zodiac_portrait",
  "modDir": "your_mods/<mod_directory_name>",
  "reference": "<selected_zodiac_id>",
  "source": "<portrait_png>",
  "palette": "<palette_gpl>"
}
```

**Example symbol check.** Use the finished symbol and the same palette.

```json
{
  "action": "check",
  "type": "zodiac_symbol",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<symbol_png>",
  "palette": "<palette_gpl>"
}
```

## Integrate the Zodiac textures

If the player asks for integration, copy the checked PNGs into the mod's package. Keep the concept, palette and comparisons in `.preview/`.

| Packaged path in the mod directory | Field on `GameSummon` |
| --- | --- |
| `data/gdpatch/mods/<mod_id>/art/portrait.png` | `icon_large` |
| `data/gdpatch/mods/<mod_id>/art/symbol.png` | `icon_16x16` |

Load each PNG from the corresponding `res://gdpatch/mods/<mod_id>/art/` path. Decode with `Image.load_png_from_buffer` and create the texture with `ImageTexture.create_from_image`. Assign the resulting texture to the intended Zodiac field. Keep the existing Zodiac ID for a redesign. For a new Zodiac, follow the [registration and Codex guidance](../../../docs/zodiacs.md#making-a-mod).

### Check the bound Zodiac in game

1. Run `validate_mod` on the bound mod directory.
2. Write a probe under `.preview/` that looks up the intended Zodiac by ID.
3. Compare each bound texture's size, visible RGB values and all alpha values with the packaged PNG.
4. Switch from the changed Zodiac to an unaffected Zodiac in the Codex. Switch back and verify both retain their own textures.

| Image | Game control to check |
| --- | --- |
| Zodiac portrait | Codex portrait. Also check the reward reveal and cast entrance when available. |
| Zodiac symbol | Codex tab and action panel symbol. |

Example probe command. Use the workspace-relative path to the probe.

```sh
node tools/headless-test/run.mjs --mod-dir "your_mods/<mod_directory_name>" --probe "<zodiac_art_probe_gd>"
```

Print `CHECK PASS` only after the probe checks the bindings and controls. Report any visual checks that still need an interactive game run.

## Deliver the portrait set

Show the approved concept and finished portrait. Show the enlarged symbol comparison with the original. Link the 16 × 16 PNG and `palette.gpl`. Use [workspace-relative chat links](../how-to-speak/SKILL.md#general-rules).
