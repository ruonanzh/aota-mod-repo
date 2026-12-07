---
name: 2d-zodiac-move
description: Read the mod-creator skill before opening this skill. Create or check Zodiac Move icons using a shared Zodiac palette and the Attack of the Astrals button mask.
---

# Zodiac Move icons

Read [mod-creator](../mod-creator/SKILL.md) first.

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

Use this skill when the player requests new Zodiac Move artwork. For a specification question, give `GameSkill.icon_48x48`, 48 × 48 pixels and a matching original sample. For a mod change, follow [mod-creator](../mod-creator/SKILL.md) and work in the bound mod directory. See [Zodiac Move rules and artwork](../../../docs/zodiacs.md).

## Deliver one icon at a time

For a set, complete this cycle before calling a tool to generate or process the next icon.

1. Run `action=check` on the first unfake PNG at the returned `path`.
2. Review that exact PNG and list any suggested changes before rendering its delivery card.
3. Open the card and check that all suggestions appear in the yellow suggestions section.
4. Put the inline image and card link in your next message before any further tool call.
5. For the last icon, send the pair in your final reply.

Use the Markdown supplied by the extension and follow [the chat image and card format](../how-to-speak/SKILL.md#general-rules). If a check fails, show the current result and explain the failure. If you suggest a visual change, show the current PNG with the suggestion on its card. Wait for the player to approve any revision. Keep the first result. Use a fresh preview name for an approved revision.

## Fill in the examples

Replace every value in angle brackets before calling a tool. Use workspace-relative paths.

| Placeholder | Value |
| --- | --- |
| `your_mods/<mod_directory_name>` | The bound mod directory |
| `<move_preview_name>` | A fresh preview name |
| `<selected_zodiac_move_id>` | The original ID selected from the `zodiac_move` references |
| `<palette_gpl>` | The approved Zodiac portrait call's `palettePath` |
| `<finished_move_png>` | The checked PNG at the generation call's `path` |
| `<move_name>`, `<gameplay_effect>` | The Move's name and effect in the player's language |
| `<card_language>` | `en` for English or `zh` for Chinese |
| `<suggested_change>` | One proposed change in the player's language |

## Select the references

1. Record the Move's in-game name, role, gameplay effect and requested visual subject.
2. Open the approved Zodiac concept locally. Use the shared `palette.gpl` from [Zodiac portrait](../2d-zodiac-portrait/SKILL.md).
3. Call `generate_2d_asset` with `action=refs` and `type=zodiac_move`. Choose an original with readable framing for the requested effect.

| Example original | Reference ID |
| --- | --- |
| [Heaven's Spear](../../../reference/art-samples/zodiac-move/skill_heavens_spear.png) | `SKILL_HEAVENS_SPEAR` |
| [Cluster Bomb](../../../reference/art-samples/zodiac-move/skill_cluster_bomb.png) | `SKILL_CLUSTER_BOMB` |
| [Earthshaker](../../../reference/art-samples/zodiac-move/skill_earthshaker.png) | `SKILL_EARTHSHAKER` |

| Meshy input | Tool parameter | Purpose |
| --- | --- | --- |
| Image 1 | `reference` | The selected original Move, enlarged 21× with nearest-neighbor sampling. Study its framing, pixel scale and shading. |
| Image 2 | `palette` | The tool sends a swatch from the shared Zodiac palette. |
| Image 3 | Automatic | The game's Zodiac Move button mask, aligned with image 1 on the 1024 × 1024 canvas. |

## Build the prompt

**Subject prompt.** Use one or two English sentences. Name the Move and choose a single shape or action that depicts its effect. Use the Zodiac's identifying features when they help the icon read at native size.

Example subject only. Replace it with the player's Move.

```text
Draw a pixel-art icon for Crescent Ward. Show two violet moth wings folded around a silver crescent.
```

**Fixed prompt.** Append this text verbatim after the subject.

```text
Match the framing, pixel scale and shading of image 1. Use the palette in image 2. Use large shapes, broad shadows and sparse highlights. Keep the main shape inside image 3's button mask. Paint solid forms and their shadows with opaque colors.
```

The tool sends `aspect_ratio: "1:1"` and `background: "opaque"`. The finished icon uses a 48 × 48 PNG with binary alpha and four transparent corners. The game draws the button frame.

## Generate and check one icon

**Example call for Crescent Ward.** Replace the subject and placeholders. Join the subject and fixed prompt with a blank line. Omit `playerRef`.

```json
{
  "action": "generate",
  "type": "zodiac_move",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<move_preview_name>",
  "reference": "<selected_zodiac_move_id>",
  "palette": "<palette_gpl>",
  "prompt": "Draw a pixel-art icon for Crescent Ward. Show two violet moth wings folded around a silver crescent.\n\nMatch the framing, pixel scale and shading of image 1. Use the palette in image 2. Use large shapes, broad shadows and sparse highlights. Keep the main shape inside image 3's button mask. Paint solid forms and their shadows with opaque colors."
}
```

Run the check on the first PNG at `path`. Use the actual path returned for the icon.

```json
{
  "action": "check",
  "type": "zodiac_move",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<finished_move_png>",
  "palette": "<palette_gpl>"
}
```

1. Require 48 × 48 dimensions, visible pixels, zero partial alpha, four transparent corners and palette compliance.
2. Inspect the raw PNG. Compare the complete finished and original icons on light and dark backgrounds.
3. Render a working card with `--draft` using the command below. Open `design-card.draft.modpage.html` and review it.
4. Compare both normal game buttons at native size and with nearest-neighbor enlargement.
5. Read `clippedPixels` as a measurement. Check whether the mask hides a feature needed to read the Move.
6. Read `highlightCoveredPixels`. Compare the blue frame while you hover over and select the icon in game.
7. Record each visual concern and its proposed correction before delivering the card.

The tool trims connected or separated regions of an oversized flat base.
The tool applies a round cut if fewer than 200 of 300 blue frame pixels remain visible.
If `hardTrimmedPixels` is greater than zero, tell the player that the cut can remove parts of the subject or decoration.
Deliver the first PNG from the tool.

## Deliver the PNG and design card

Run the renderer from the workspace root. Pass the preview directory containing the checked `asset.png`. Use the Move's in-game name, effect and the player's language. Use `--lang en` for English or `--lang zh` for Chinese. When rendering the delivery card, omit `--draft`. If the review identifies concerns, add one `--suggestion "<suggested_change>"` for each one. The player can select a suggestion in Mod Page Editor and send a comment.

Example delivery card command. Replace the placeholders with the values for this Move.

```sh
node tools/art-card/render.mjs --job "your_mods/<mod_directory_name>/.preview/static-art-<move_preview_name>" --name "<move_name>" --effect "<gameplay_effect>" --lang "<card_language>"
```

1. Open `design-card.modpage.html`. Check the raw image, shared palette, name, effect and both complete icons.
2. Check both game-button previews at native size and enlarged. Confirm each proposed change appears in the yellow suggestions section.
3. Deliver the checked PNG and card together before starting another icon.

Example chat pair. Use the actual workspace-relative paths for both artifacts.

```md
![<move_name> icon](your_mods/<mod_directory_name>/.preview/static-art-<move_preview_name>/asset.png)

[Open the <move_name> design card](your_mods/<mod_directory_name>/.preview/static-art-<move_preview_name>/design-card.modpage.html)
```

If processing produced only a raw image, show it and explain what blocked the finished PNG.

For an approved local correction, call `action=process` with a fresh `name` and the raw PNG as `source`. To trim only the base of an existing Move icon, pass the finished 48 × 48 PNG as the source. Keep the same `type`, original `reference` and `palette`. Pass the approved crop or background key when needed. Check and deliver the new result with a new card. If the source is an edited copy, pass the original Meshy PNG to the renderer with `--raw`.

## Bind the icon

When integration is requested, follow [Package and bind a PNG](../2d-art/SKILL.md#package-and-bind-a-png). Set `GameSkill.icon_48x48` on the intended Zodiac Move. For a new Move, follow the [Zodiac resource and registration guidance](../../../docs/zodiacs.md#making-a-mod).

Run `validate_mod` and the [isolated game test](../mod-creator/SKILL.md#test-the-mod-headlessly). Check the icon in the battle action HUD, the Codex and the reward choice when available. Compare an unaffected original on the same screens.
