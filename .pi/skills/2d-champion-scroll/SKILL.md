---
name: 2d-champion-scroll
description: Read the mod-creator skill before opening this skill. Create, reuse or check champion and common Scroll icons for Attack of the Astrals.
---

# Champion and common Scrolls

Read [mod-creator](../mod-creator/SKILL.md) first.

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

Use the champion workflow for a champion’s default or conditional Scroll. Use the common workflow for a Scroll in the common pool. For a specification question, give the slot, size and a matching original sample. For a mod change, follow [mod-creator](../mod-creator/SKILL.md) and work in the bound mod directory.

## Deliver one icon at a time

For a set, complete this cycle for one icon before calling any tool to generate or process the next icon.

1. Generate or process the icon once. Run `action=check` on the first unfake output (`asset.png` at the returned `path`).
2. If it passes, use that exact PNG for the card and delivery. List any suggested changes before rendering the card.
3. Render and open the card. Verify that each proposed change appears in the yellow suggestions section. The extension supplies the Markdown for this icon.
4. Put the inline image and card link in the text of your next assistant message, before any tool calls.
5. In that same message, call the tool for the next icon if one remains. For the last icon, send the pair in your final reply.

Use [the chat image and card format](../how-to-speak/SKILL.md#general-rules).

If the check fails, show the current PNG, identify the failed check and suggest a correction.
If you recommend a visual change, put the suggestion on the card and show it with the current PNG.
In both cases, wait for the player to approve the proposed change before editing, reprocessing or regenerating that icon.
This includes background removal, color changes and reframing.

Keep the first output for comparison. Use a fresh preview name for an approved revision and repeat the check and delivery steps.

If you recommend a change, add one `--suggestion "<suggested_change>"` per item when rendering the card. Write each suggestion in the player’s language. Omit this option when you have no suggestions.

The player can select a suggestion in Mod Page Editor and send a comment. Use the player’s feedback to identify which changes they approve.

## Plan the Scrolls

Record each Scroll's name, effect, power level and source. Choose one emblem that conveys the requested effect.

If the player requests a complete new champion pool without a count, start the proposal with five default Scrolls. Each original champion had five in build `27106769`. Use the player's requested count when supplied. If an enhanced Scroll has a base version, reuse that version's image by default. Use a distinct image when the player requests one. [Scroll catalog and pool behavior](../../../docs/scrolls.md)

## Set the icon specification

Each generation uses `aspect_ratio: "1:1"` and `background: "opaque"`. Use workspace-relative paths in the bound mod.

| Deliverable | Specification |
| --- | --- |
| Scroll illustration | One 48 × 48 PNG for `GameSpell.icon_48x48` |
| Transparency | Fully transparent background and four clear corners. Opaque subject and outline. |
| Visual style | Pixel art with a distinct outline that follows the subject. Use broad shapes that read at native size. |
| Interface | The game draws the paper, frame and level badge. Generate the emblem for the paper. |

All 63 original regions in build `27106769` have irregular silhouettes bounded by transparent pixels. Visible pixels that touch transparency along an edge use two to twelve colors per region. For the new icons, draw a visible outline using darker palette shades where the subject needs separation. Follow the silhouette and vary the edge color with the material and lighting. [Original Scroll samples](../../../reference/art-samples/README.md#scrolls)

## Champion Scroll workflow

Read the approved concept locally and use the champion’s approved `palette.gpl`. Keep concept images out of the generation call.

### Select the references

Call `generate_2d_asset` with `action=refs` and `type=scroll`. Select a reference marked `champion`, including conditional champion Scrolls. Choose it by visual shape, materials or effect. For the approved concept and palette, see the [champion portrait skill](../2d-champion-portrait/SKILL.md).

| Meshy input | Tool parameter | Purpose |
| --- | --- | --- |
| Image 1 | `reference` | Original Scroll from the same slot. The tool enlarges its 48 × 48 PNG by 21× using nearest-neighbor sampling. |
| Image 2 | `palette` | Approved champion's `palette.gpl`. The tool builds a swatch from it. |
| Image 3 | Automatic | The game’s Scroll button clip mask, aligned with image 1 on the same 1024 × 1024 canvas. |

### Build the champion prompt

**Subject prompt.** Write one short English sentence from the player's request. Name the Scroll and describe one emblem that conveys its effect. Include decorative light only if the player requests it.

Example subject only. Replace it with the player's subject.

```text
Draw only a blue shield emblem for Guard.
```

**Fixed prompt.** Append this text verbatim after the subject.

```text
Match image 1’s pixel scale. Use image 2’s palette. Use a few large shapes, broad shadows and sparse highlights. Fit the emblem inside image 3’s mask.
```

See [five example subjects](scroll-examples.md). Each uses the same fixed prompt.

**Example call for Guard.** Replace the subject and reference ID for the player’s Scroll. Join the subject and fixed text with a blank line in `prompt`. Omit `playerRef`.

```json
{
  "action": "generate",
  "type": "scroll",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<scroll_preview_name>",
  "reference": "SPELL_GUARD",
  "palette": "<palette_gpl>",
  "prompt": "Draw only a blue shield emblem for Guard.\n\nMatch image 1’s pixel scale. Use image 2’s palette. Use a few large shapes, broad shadows and sparse highlights. Fit the emblem inside image 3’s mask."
}
```

## Common Scroll workflow

Call `generate_2d_asset` with `action=refs` and `type=scroll`. Select an original marked `common` whose shape or effect suits the player’s request. Examples available in the game are Heroes' Test (`SPELL_CHALLENGE_1`), Dark Bargain (`SPELL_CHALLENGE_2`) and Sacrifice (`SPELL_SACRIFICE_1`).

| Meshy input | Source |
| --- | --- |
| Image 1 | The selected common Scroll. The tool enlarges its 48 × 48 icon by 21× with nearest-neighbor sampling. |
| Image 2 | The game’s Scroll button clip mask on the same 1024 × 1024 canvas. |

Omit `palette` and `playerRef`. Include any colors the player requests in the subject.

### Build the common prompt

**Subject prompt.** Write one short English sentence describing the emblem and its meaning.

Example subject only. Replace it with the player’s Scroll and design.

```text
Draw a cracked red heart for Sacrifice.
```

**Fixed prompt.** Append this text verbatim after the subject.

```text
Match image 1’s pixel scale and shading. Use a few large shapes, broad shadows and sparse highlights. Fit the emblem inside image 2’s mask.
```

**Example call for Sacrifice.** Replace the subject, reference ID and placeholders. Join the subject and fixed text with a blank line in `prompt`.

```json
{
  "action": "generate",
  "type": "scroll",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<scroll_preview_name>",
  "reference": "SPELL_SACRIFICE_1",
  "prompt": "Draw a cracked red heart for Sacrifice.\n\nMatch image 1’s pixel scale and shading. Use a few large shapes, broad shadows and sparse highlights. Fit the emblem inside image 2’s mask."
}
```

## Process and check either Scroll

Keep `raw` for the original Meshy result. After the player approves a correction, work on a copy of the raw PNG. Call `action=process` with that copy as `source`, the same `type` and `reference`, and a fresh `name`. Pass the approved palette for a champion Scroll. Omit it for a common Scroll. Use the crop recorded under `mapping` in `result.json` if the edit kept the same framing. Run this check on the first output and on any revised PNG before delivery.

Example champion check call. Use the finished PNG and the approved champion palette.

```json
{
  "action": "check",
  "type": "scroll",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<finished_scroll_png>",
  "palette": "<palette_gpl>"
}
```

Example common check call. Use the finished PNG.

```json
{
  "action": "check",
  "type": "scroll",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<finished_scroll_png>"
}
```

1. Check the reported size, visible pixels and four transparent corners. For champion Scrolls, also check the palette. Require `alpha.partial` to equal zero.
2. Compare the raw image, finished icon and selected original. View both icons at native size on light and dark backgrounds.
3. Read `clippedPixels` and inspect the emblem on the original Scroll base at native size. Edge pixels may extend outside the mask.
4. Inspect an integer nearest-neighbor enlargement for broken edges, stray pixels, unrequested decorative effects or baked-in UI elements.
5. If the mask hides part of the design, show the mounted preview and explain what is hidden. Wait for player approval before reframing.

## Deliver the design card

Before delivery, check the final icon and card against the player's requested Scroll name, effect and design.

Run the renderer from the workspace root. Use the preview directory containing the final `asset.png`. Use the player's language for the name and effect. Use `zh` for Chinese labels and `en` for English labels. Include the power level in the effect text. If a variant reuses the base icon, name the variant there.

Example design card command. Use the requested Scroll name and effect.

```sh
node tools/art-card/render.mjs --job "<preview_directory>" --name "<scroll_name>" --effect "<scroll_effect>" --lang "<card_language>"
```

If you processed an edited copy of the raw image, add `--raw "<original_meshy_png>"`.

Open `design-card.modpage.html`. Check that the card shows the raw Meshy image, the selected original and the finished 48 × 48 PNG. Compare the new and original icons on the same 54 × 54 game Scroll base at native size and integer zoom. Check the clipping count. The champion card shows the approved palette. The common card shows the colors used in the finished PNG. Include any change you recommend in chat in the suggestions list on this version’s card.

If the player requests integration, bind the checked PNG to `GameSpell.icon_48x48`. Follow [package and bind a PNG](../2d-art/SKILL.md#package-and-bind-a-png). Run `validate_mod` and the isolated game test. Check the intended Scroll button or reward card, its level badge and an unaffected Scroll. Confirm a shared icon loads for each intended variant.
