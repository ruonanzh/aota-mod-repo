---
name: 2d-champion-icon
description: Read the mod-creator skill before opening this skill. Reuse, create or check champion Move and Upgrade icons for Attack of the Astrals.
---

# Champion icons

Read [mod-creator](../mod-creator/SKILL.md) first.

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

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

## Champion Move icon

For Move+, reuse the base Move icon.

Start from the approved champion concept and its palette.

### Select the references

Call `generate_2d_asset` with `action=refs` and `type=champion_move`. Choose an original Move that shows a similar action at icon size.

| Ark input | Tool parameter | Purpose |
| --- | --- | --- |
| Image 1 | `reference` | The selected original Move ID. Match its framing, pixel scale and shading. |
| Image 2 | `palette` | The approved champion's `palette.gpl`. The tool builds a color swatch from it. |
| Image 3 | `playerRef` | The approved concept image in the bound mod directory. Use its champion and equipment. |

### Build the prompt

Write one or two English sentences naming the Move and what the champion does. Include the equipment needed to read the action. Append the fixed text below verbatim.

```text
Match the framing, pixel scale and shading of image 1. Use only the colors in image 2. Paint the champion’s solid forms with opaque colors, including their shadows.
```

Example only. Replace this subject with the player’s champion and action.

```text
Draw a game pixel-art icon for Force of Will. Show the champion from image 3 raising his lighthouse shield with resolve.
```

The tool requests a transparent 1024 × 1024 PNG from Ark. The finished Move icon uses a transparent 48 × 48 canvas.

### Generate and check one Move

Replace angle-bracket placeholders with workspace-relative paths or a fresh preview name. Example call. Replace the subject and reference ID. Copy the fixed prompt text as written.

```json
{
  "action": "generate",
  "type": "champion_move",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<move_preview_name>",
  "reference": "SKILL_BASTION_SKILL",
  "palette": "<palette_gpl>",
  "playerRef": "<approved_concept_image>",
  "prompt": "Draw a game pixel-art icon for Force of Will. Show the champion from image 3 raising his lighthouse shield with resolve.\n\nMatch the framing, pixel scale and shading of image 1. Use only the colors in image 2. Paint the champion’s solid forms with opaque colors, including their shadows."
}
```

Inspect the raw PNG and the finished icon on light and dark backgrounds. At native size, check that the champion, action and signature equipment remain readable. Check solid surfaces and shadows for unintended transparency.

```json
{
  "action": "check",
  "type": "champion_move",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<finished_move_png>",
  "palette": "<palette_gpl>"
}
```

### Deliver the design card

Show the raw PNG, finished icon and original Move side by side. Include nearest-neighbor enlargements and native-size views of both icons. Label the card with the in-game Move name, its gameplay effect and the champion's palette. Deliver the finished PNG with the card.

### Bind and check the Move icon

For integration, follow [Package and bind a PNG](../2d-art/SKILL.md#package-and-bind-a-png). Assign the checked 48 × 48 texture to the intended `GameSkill.icon_48x48`.
For a champion-specific change, see how [Arena Warden](../../../reference/arena_warden/data/gdpatch/mods/arena_warden/mod.gd) copies `skill_data` before registration.
In an isolated game, compare the battle HUD and Codex icons with the packaged PNG. Check an unaffected Move too.
See [Icons per champion](../../../docs/champions.md#icons-per-champion) for the game scripts that read these fields.

## Champion Upgrade icons

Use this section for leader, solo and pair Upgrade icons. A full champion set has one leader, ten solo and eight pair Upgrades. Each slot uses a 24 × 24 PNG. All 576 pixels must have alpha 255, including the background and four corners. Bind the PNG to the Upgrade's `GameChampionPassive.icon_16x16` field. See [Champion Upgrades](../../../docs/champions.md#champion-upgrades) for the config fields and eligibility rules.

Use the approved champion’s `palette.gpl` for new art. Add light effects only when the player requests them.

### Select an Upgrade reference

1. Call `generate_2d_asset` with `action=refs` and `type=upgrade`.
2. Open a same-category reference whose composition suits the Upgrade. The table gives examples.
3. Record the Upgrade's name, gameplay effect and required partner when applicable.

| Category | Original references | Composition to study |
| --- | --- | --- |
| Leader | [Chivalry](../../../reference/art-samples/upgrade-leader/chivalry.png) (`CHIVALRY`), [Future Sight](../../../reference/art-samples/upgrade-leader/future_sight.png) (`FUTURE_SIGHT`), [War Cry](../../../reference/art-samples/upgrade-leader/warcry.png) (`WARCRY`) | A close crop or an emblem that shows the leader’s defining trait. |
| Solo | [Oasis Crystal](../../../reference/art-samples/upgrade-solo/oasis_crystal.png) (`OASIS_CRYSTAL`), [Dreamcatcher](../../../reference/art-samples/upgrade-solo/dreamcatcher.png) (`DREAMCATCHER`), [Axe Boomerang](../../../reference/art-samples/upgrade-solo/axe_boomerang.png) (`AXE_BOOMERANG`) | One crystal, equipment detail or other shape that represents the improvement. |
| Pair | [Rune of Resonance](../../../reference/art-samples/upgrade-pair/rune_of_resonance.png) (`RUNE_OF_RESONANCE`), [Consultation](../../../reference/art-samples/upgrade-pair/consultation.png) (`CONSULTATION`), [Acrobatics](../../../reference/art-samples/upgrade-pair/acrobatics.png) (`ACROBATICS`) | A symbol, equipment detail or close crop that shows the partner’s contribution. |

The pair category describes team eligibility through `pair_champion_job`. A symbol or equipment detail can represent the partner’s contribution on its own.

| Ark input | Tool parameter | Purpose |
| --- | --- | --- |
| Image 1 | `reference` | The original Upgrade ID from `refs`. Match its composition, pixel scale and shading. |
| Image 2 | `palette` | The approved champion's `palette.gpl`, which the tool sends as a swatch. |

### Build the Upgrade prompt

**Subject prompt.** Write one short English sentence from the player’s request. Choose one symbol, object or close-up that conveys the Upgrade. Use the approved concept locally to identify a feature when needed. Send only the original Upgrade icon and the palette swatch.

Example subjects only. Replace the subject with the player’s Upgrade.

| Category | Example subject |
| --- | --- |
| Leader | Show one brass lighthouse badge for Chivalry. |
| Solo | Show one faceted sea-blue crystal for Oasis Crystal. |
| Pair | Show one angular rune carved into a blue shield plate for Rune of Resonance. |

**Fixed Upgrade prompt.** Append this text verbatim after the subject for leader, solo and pair Upgrades.

```text
Match the pixel scale of image 1. Use image 2’s palette. Use a few large shapes, broad shadows and sparse highlights. Fill the square with opaque color, including all four corners.
```

The tool requests an opaque 1024 × 1024 PNG from Ark. The style input uses a 1024 × 1024 guide. Each original pixel becomes a 42 × 42 block in the centered 1008 × 1008 region. The finished icon is the opaque 24 × 24 square.

See the [19 worked subjects](upgrade-examples.md) for one complete champion set. Replace each example with the player's subject.

### Generate and check one Upgrade

**Example call for Chivalry.** Replace the subject, reference ID and placeholders. Join the subject and fixed Upgrade text with a blank line in `prompt`. Use `type=upgrade` for all three categories.

```json
{
  "action": "generate",
  "type": "upgrade",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<upgrade_preview_name>",
  "reference": "CHIVALRY",
  "palette": "<palette_gpl>",
  "prompt": "Show one brass lighthouse badge for Chivalry.\n\nMatch the pixel scale of image 1. Use image 2’s palette. Use a few large shapes, broad shadows and sparse highlights. Fill the square with opaque color, including all four corners."
}
```

1. Open the PNGs returned as `raw` and `path`.
2. Compare the finished icon with the selected original at 24 × 24 and with nearest-neighbor enlargement.
3. Check that the main shape and Upgrade cue read at native size. Check that the opaque background reaches each edge.
4. Run the check below. Require 24 × 24, 576 opaque pixels, zero transparent or partial pixels and zero palette mismatches.
5. If details obscure the symbol in a passing image, show it at native size on the card and explain what is hard to read.

Example check call. Use the finished PNG and the player’s palette.

```json
{
  "action": "check",
  "type": "upgrade",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<finished_upgrade_png>",
  "palette": "<palette_gpl>"
}
```

For an integrated mod, follow [Package and bind a PNG](../2d-art/SKILL.md#package-and-bind-a-png) and run `validate_mod`. In the isolated game, compare the PNG with the icon on the champion's codex page. Check an unaffected Upgrade too. Check leader selection for a leader Upgrade and the reward flow for a solo Upgrade. Check pair eligibility with and without the required partner.

### Deliver the Upgrade design card

Before delivery, check the final icon and card against the player's requested Upgrade name, effect and design.

Run this command from the workspace root. Pass the preview directory that contains the finished `asset.png`. Use the new preview directory if you reprocessed the raw image. For a manually edited source, add `--raw "<original_generated_png>"`. Use a provisional name or state that the gameplay effect is pending if the player has yet to provide either.

Example design card command. Use the requested Upgrade name and effect. Use `--lang en` for English or `--lang zh` for Chinese.

```sh
node tools/art-card/render.mjs --job "your_mods/<mod_directory_name>/.preview/static-art-<upgrade_preview_name>" --name "<in_game_upgrade_name>" --effect "<gameplay_effect>" --lang "<card_language>"
```

Open `design-card.modpage.html` and check the raw PNG, finished icon and original icon. Check the native-size views, nearest-neighbor enlargements, name, effect and palette. Include any change you recommend in chat in the suggestions list on this version’s card.
