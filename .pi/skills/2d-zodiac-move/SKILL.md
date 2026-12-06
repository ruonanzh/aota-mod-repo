---
name: 2d-zodiac-move
description: Create or check Zodiac Move icons using a shared Zodiac palette and the Attack of the Astrals button mask.
---

# Zodiac Move icons

Use this skill when the player requests new Zodiac Move artwork. For a specification question, give `GameSkill.icon_48x48`, 48 × 48 pixels and a matching original sample. For a mod change, follow [mod-creator](../mod-creator/SKILL.md) and work in the bound mod directory. See [Zodiac Move rules and artwork](../../../docs/zodiacs.md).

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

Example call. Replace the subject, original ID and preview name. Use the actual bound mod directory and approved palette path. Omit `playerRef`.

```json
{
  "action": "generate",
  "type": "zodiac_move",
  "modDir": "your_mods/dusk_moth",
  "name": "crescent_ward_v1",
  "reference": "SKILL_HEAVENS_SPEAR",
  "palette": "your_mods/dusk_moth/.preview/static-art-dusk_moth_portrait_v1/palette.gpl",
  "prompt": "Draw a pixel-art icon for Crescent Ward. Show two violet moth wings folded around a silver crescent.\n\nMatch the framing, pixel scale and shading of image 1. Use the palette in image 2. Use large shapes, broad shadows and sparse highlights. Keep the main shape inside image 3's button mask. Paint solid forms and their shadows with opaque colors."
}
```

Run the check on the first PNG at `path`. Use the actual path returned for the icon.

```json
{
  "action": "check",
  "type": "zodiac_move",
  "modDir": "your_mods/dusk_moth",
  "source": "your_mods/dusk_moth/.preview/static-art-crescent_ward_v1/asset.png",
  "palette": "your_mods/dusk_moth/.preview/static-art-dusk_moth_portrait_v1/palette.gpl"
}
```

1. Require 48 × 48 dimensions, visible pixels, zero partial alpha, four transparent corners and palette compliance.
2. Inspect the raw PNG. Compare the complete finished and original icons on light and dark backgrounds.
3. Render a working card with `--draft` using the command below. Open `design-card.draft.modpage.html` and review it.
4. Compare both normal game buttons at native size and with nearest-neighbor enlargement.
5. Read `clippedPixels` as a measurement. Check whether the mask hides a feature needed to read the Move.
6. Record each visual concern and its proposed correction before delivering the card.

Original icons can extend past the button mask. Judge the action and subject from the mounted preview. Use the complete first PNG for delivery.

## Deliver the PNG and design card

Run the renderer from the workspace root. Pass the preview directory containing the checked `asset.png`. Use the Move's in-game name, effect and the player's language. Use `--lang en` for English or `--lang zh` for Chinese. When rendering the delivery card, omit `--draft`. If the review identifies concerns, add one `--suggestion "<suggested change>"` for each one.

Example command for the first Crescent Ward icon. Replace the example values with the player's Move and the measured concern.

```sh
node tools/art-card/render.mjs --job "your_mods/dusk_moth/.preview/static-art-crescent_ward_v1" --name "Crescent Ward" --effect "Give an adjacent ally Protect." --lang en --suggestion "Move the crescent inward so its upper tip stays visible in the game button."
```

1. Open `design-card.modpage.html`. Check the raw image, shared palette, name, effect and both complete icons.
2. Check both game-button previews at native size and enlarged. Confirm each proposed change appears in the yellow suggestions section.
3. Show the exact checked PNG inline and link its card in the same chat message.
4. For a set, deliver this pair before calling a tool for the next icon.

Example chat pair. Use the actual workspace-relative paths for both artifacts.

```md
![Crescent Ward icon](your_mods/dusk_moth/.preview/static-art-crescent_ward_v1/asset.png)

[Open the Crescent Ward design card](your_mods/dusk_moth/.preview/static-art-crescent_ward_v1/design-card.modpage.html)
```

If a check fails, show the current result and explain the failed check. If you identify a visual concern, show the current PNG with its suggested correction on the card. Wait for the player's approval before editing, reprocessing or regenerating it. Keep the first output for comparison.

If processing produced only a raw image, show it and explain what blocked the finished PNG.

For an approved local correction, call `action=process` with a fresh `name` and the raw PNG as `source`. Keep the same `type`, original `reference` and `palette`. Pass the approved crop or background key when needed. Check and deliver the new result with a new card. If the source is an edited copy, pass the original Meshy PNG to the renderer with `--raw`.

## Bind the icon

When integration is requested, follow [Package and bind a PNG](../2d-art/SKILL.md#package-and-bind-a-png). Set `GameSkill.icon_48x48` on the intended Zodiac Move. For a new Move, follow the [Zodiac resource and registration guidance](../../../docs/zodiacs.md#making-a-mod).

Run `validate_mod` and the [isolated game test](../mod-creator/SKILL.md#test-the-mod-headlessly). Check the icon in the battle action HUD, the Codex and the reward choice when available. Compare an unaffected original on the same screens.
