---
name: 2d-art
description: Create, replace or check pixel art for champions, Moves, Upgrades, Scrolls and Zodiacs in Attack of the Astrals. This includes battle sprites and effects.
---

# Direct art for Attack of the Astrals

For a specification question, give the resource field, pixel dimensions and a matching original sample.
Use the guides for [champions](../../../docs/champions.md), [Scrolls](../../../docs/scrolls.md) and [Zodiacs](../../../docs/zodiacs.md).
For a mod change, follow the proposal and confirmation steps in [mod-creator](../mod-creator/SKILL.md).

## Agree on the design

For a new champion or Zodiac, use the concept image the player supplies or approves.
If the intended image is unclear, ask which image to use.
If the player needs a concept, use `generate_concept_art` after the player approves the mod proposal.
Describe the subject, silhouette, clothing and identifying objects. Request the concept view specified by the portrait artist.
Show the generated image and wait for approval. If generation is unavailable, ask the player for an image.

Record the approved concept, palette and identifying features under the bound mod directory’s `.preview/` directory.
Give each colour a purpose in the design record. Save a separate palette file with one hex colour per line.
Read the concept and palette files at the workspace paths you will give the artists.
Reuse the record for later work on the same design.

## Dispatch AOTA artists

List the assets to create and the existing art to reuse. Identify the intended resource field and where the player sees it.
Give each artist the same approved design, palette and a separate working directory under `.preview/`.
Use finished player artwork directly when it fits its intended slot.
For Grid work, use the [AOTA Grid format](#aota-character-grids).

| Artist | What the lead agent puts in the brief |
| --- | --- |
| [Portrait artist](../../agents/portrait-artist.md) | Identify the portrait slots, the two features to preserve at small sizes and their priority if space is limited. |
| [Icon artist](../../agents/icon-grid-artist.md) | Name the asset, gameplay effect and visual cue that distinguishes it from the other icons. |
| [Battle artist](../../agents/battle-grid-artist.md) | Describe the stance, equipment hand, action rhythm and the visible instant of release. Name the gameplay template if one is already set. |

1. Call the project `subagent` tool directly. For one assignment, use `agent` and `task`.
2. For a new champion, use `tasks` to dispatch portraits, gameplay icons and battle key poses together.
3. Read the foreground receipts. Open the artists’ native-size comparisons and compare them with the approved design.
4. Check the priority features across the portrait, symbol and battle poses. Check that the Move icon and release pose communicate the same action.
5. Approve the idle and release key poses before requesting the remaining frames. Split long clips into frame groups.
6. For a revision, send the specific finding and prior file paths to the same profile. If dispatch fails, resolve the cause and retry.

## Review the delivery

Follow the [integration and game checks](#integrate-aota-artwork) for a mod.
For a new champion, show the concept and finished assets together. Include a playable preview of the bound clips at game speed.
For an individual asset, show its finished PNG or animation. Report in-game results and any pending visual checks.

## AOTA character grids

Declare a palette, then one or more named sprite blocks. Each key represents one pixel. A period is transparent.
Declare each visible key with an approved six-digit RGB colour. Each row must match the declared width. End each block with `end`.
The following block illustrates the syntax.

```text
palette amber
  . = transparent
  k = #111412
  g = #FDD769
sprite wick 3x3
  .k.
  kgk
  .k.
end
```

Read the same-slot [original samples](../../../reference/art-samples/README.md). Use the reference dimensions and alpha rules for the target asset.
The parent supplies the approved palette. The artist saves the editable .sprite file and returns its path and block names in the foreground receipt.

## Integrate AOTA artwork

### Package and bind a PNG

Keep working drawings and previews under `.preview/` in the bound mod directory.
For a mod that ships loose PNG files with GDPatch, the following layout worked in the isolated macOS test.

1. In the mod directory, save the finished PNG at `data/gdpatch/mods/<mod_id>/art/<name>.png`.
2. Read `res://gdpatch/mods/<mod_id>/art/<name>.png` with `FileAccess.get_file_as_bytes`.
3. Decode the PNG bytes with `Image.load_png_from_buffer`.
4. If decoding fails, correct the PNG or its path before continuing.
5. When decoding returns `OK`, create the texture with `ImageTexture.create_from_image`.
6. If the mod changes a shared resource for one owner, give that owner a separate copy.
7. Assign the texture to the field for the requested asset.

### Verify the integrated mod

Assemble the approved battle frames as Godot `SpriteFrames` using the artist’s timing and release cue.
For a projectile or impact, check the Move sequence and the intended front or rear layer.
Run `validate_mod` and the [isolated game test](../mod-creator/SKILL.md#test-the-mod-headlessly).
Check the changed button or sprite and an unaffected original. Test target selection, cancellation, movement, release and both facing directions.
If the preview and game differ, check the packaged path and texture binding.
