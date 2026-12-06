---
name: 2d-champion-scroll
description: Plan, reuse, create or check a champion's dedicated Scrolls and their icons for Attack of the Astrals.
---

# Champion Scrolls

Use this skill for Scrolls in a champion's `spell_pool`. For a specification question, give the slot, size and a matching original sample. For a mod change, follow [mod-creator](../mod-creator/SKILL.md) and work in the bound mod directory.

## Plan the Scrolls

Record each Scroll's name, effect, power level and source. Derive one clear focal shape from the effect, target or champion's signature equipment. Read the approved concept locally. Use the champion’s approved `palette.gpl` for the set. Decide how its colors show the subject's material, lighting and effect.

If the player requests a complete new champion pool without a count, start the proposal with five default Scrolls. Each original champion had five in build `27106769`. Use the player's requested count when supplied. If an enhanced Scroll has a base version, reuse that version's image by default. Use a distinct image when the player requests one. When testing gameplay, reuse suitable game art until the player requests new icons. [Scroll catalog and pool behavior](../../../docs/scrolls.md)

## Set the icon specification

| Deliverable | Specification |
| --- | --- |
| Scroll illustration | One 48 × 48 PNG for `GameSpell.icon_48x48` |
| Transparency | Fully transparent background and four clear corners. Opaque subject and outline. |
| Visual style | Pixel art with a distinct outline that follows the subject. Use colors from the champion palette. |
| Interface | The game draws the paper, frame and level badge. Generate the emblem for the paper. |

All 63 original regions in build `27106769` have irregular silhouettes bounded by transparent pixels. Visible pixels that touch transparency along an edge use two to twelve colors per region. For the new icons, draw a visible outline using darker palette shades where the subject needs separation. Follow the silhouette and vary the edge color with the material and lighting. [Original Scroll samples](../../../reference/art-samples/README.md#scrolls)

## Select the references

Call `generate_2d_asset` with `action=refs` and `type=scroll`. Open a matching original Scroll. Choose it by visual shape, materials or effect. For the approved concept and palette, see the [champion portrait skill](../2d-champion-portrait/SKILL.md).

| Meshy input | Tool parameter | Purpose |
| --- | --- | --- |
| Image 1 | `reference` | Original Scroll from the same slot. The tool enlarges its 48 × 48 PNG by 21× using nearest-neighbor sampling. |
| Image 2 | `palette` | Approved champion's `palette.gpl`. The tool builds a swatch from it. |
| Image 3 | Automatic | The game’s Scroll button clip mask, aligned with image 1 on the same 1024 × 1024 canvas. |

## Build the prompt

**Subject prompt.** Write one short English sentence from the player's request. Name the Scroll and describe one emblem that conveys its effect. Include decorative light only if the player requests it.

Example subject only. Replace it with the player's subject.

```text
Draw only a blue shield emblem for Guard.
```

**Fixed prompt.** Append this text verbatim after the subject.

```text
Match image 1’s pixel scale. Use image 2’s palette in a few broad shapes. Fit the emblem inside image 3’s mask.
```

See [five example subjects](scroll-examples.md). Each uses the same fixed prompt.

## Generate and check one icon

Make one icon at a time. For a set, use one generation call per distinct illustration. Replace angle-bracket placeholders with workspace-relative paths or a fresh preview name. The tool sends `aspect_ratio: "1:1"` and `background: "opaque"`. The finished icon uses a 48 × 48 transparent canvas.

**Example call for Guard.** Replace the subject and reference ID for the player’s Scroll. Join the subject and fixed text with a blank line in `prompt`. Omit `playerRef`.

```json
{
  "action": "generate",
  "type": "scroll",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<scroll_preview_name>",
  "reference": "SPELL_GUARD",
  "palette": "<palette_gpl>",
  "prompt": "Draw only a blue shield emblem for Guard.\n\nMatch image 1’s pixel scale. Use image 2’s palette in a few broad shapes. Fit the emblem inside image 3’s mask."
}
```

Keep `raw` for the original Meshy result. If a backdrop survives processing, isolate the illustration on a transparent copy of the raw PNG. Preserve solid shapes and outline pixels. Call `action=process` with the edited PNG as `source`, the same `type`, `reference` and `palette`, and a fresh `name`. Use the crop recorded under `mapping` in `result.json` if the edit kept the same framing. Use the last accepted `path` for the finished PNG. Run this check on every delivered PNG.

Example check call. Use the finished PNG and the player’s palette.

```json
{
  "action": "check",
  "type": "scroll",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<finished_scroll_png>",
  "palette": "<palette_gpl>"
}
```

1. Check the reported size, visible pixels, four transparent corners and palette. Require `alpha.partial` to equal zero.
2. Compare the raw image, finished icon and selected original. View both icons at native size on light and dark backgrounds.
3. Require `clippedPixels` to equal zero. Check that the whole emblem reads on the original Scroll base at native size.
4. Inspect an integer nearest-neighbor enlargement for broken edges, stray pixels, unrequested decorative effects or baked-in UI elements.
5. If the mask clips the emblem, add transparent padding around the raw artwork. Process it with unfake under a fresh name and check again. Preserve the whole emblem.

## Deliver the design card

Before delivery, check the final icon and card against the player's requested Scroll name, effect and design.

Run the renderer from the workspace root. Use the preview directory containing the final `asset.png`. Use the player's language for the name and effect. Use `zh` for Chinese labels and `en` for English labels. Include the power level in the effect text. If a variant reuses the base icon, name the variant there.

Example design card command. Use the requested Scroll name and effect.

```sh
node tools/art-card/render.mjs --job "<preview_directory>" --name "<scroll_name>" --effect "<scroll_effect>" --lang "<card_language>"
```

If you processed an edited copy of the raw image, add `--raw "<original_meshy_png>"`.

Open `design-card.modpage.html`. Check that the card shows the raw Meshy image, the selected original and the finished 48 × 48 PNG. Compare the new and original icons on the same 54 × 54 game Scroll base at native size and integer zoom. Check the clipping count and champion palette. Deliver a link to the finished PNG and a link to the card for each distinct illustration. If a visual check is pending, deliver both links and identify the issue before another generation.

If the player requests integration, bind the checked PNG to `GameSpell.icon_48x48`. Follow [package and bind a PNG](../2d-art/SKILL.md#package-and-bind-a-png). Run `validate_mod` and the isolated game test. Check the intended Scroll button or reward card, its level badge and an unaffected Scroll. Confirm a shared icon loads for each intended variant.
