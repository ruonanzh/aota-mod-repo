---
name: 2d-art
description: Create, replace or check pixel art for champions, Moves, Upgrades, Scrolls and Zodiacs in Attack of the Astrals. This includes battle sprites and effects.
---

# Direct art for Attack of the Astrals

For a specification question, give the resource field, pixel dimensions and a matching original sample.
Use the guides for [champions](../../../docs/champions.md), [Scrolls](../../../docs/scrolls.md) and [Zodiacs](../../../docs/zodiacs.md).
For a mod change, follow the proposal and confirmation steps in [mod-creator](../mod-creator/SKILL.md).

## Create static artwork

For static artwork, use this section and then follow [Integrate AOTA artwork](#integrate-aota-artwork).
For champion battle sprites, follow [Create battle animations](#create-battle-animations). For effects, continue with [Agree on the design](#agree-on-the-design).

1. Choose the art slot. Call `generate_2d_asset` with `action=refs` and the slot type.
2. Choose a same-slot original for composition and pixel grain. Use the player's palette or the approved character palette.
3. Give Meshy a short English prompt. Identify the style reference, palette swatch and any character reference by their input order.
4. Specify the reference canvas, pixel block size and margins returned for the slot.
5. Call `action=generate` with the bound mod directory, a new preview name, slot type, prompt and palette.
6. Open the raw PNG and the finished asset. Compare the result against the original at native size.
7. Use `action=process` with a new name to change local processing. Use `action=check` to inspect an existing PNG.
8. To resume a recorded generation, supply its task ID and the same preview name.

For an Upgrade, show the champion receiving the improvement. Show the change on their equipment, stance or ability.
For a champion Move, show the champion performing the action. A weapon can appear in their hands.
For a champion face or small symbol, the player can supply a character reference or request a direct drawing.

## Create battle animations

Use the [Silhouette Tailor example](../../../reference/animation-templates/silhouette-tailor.txt) as the starting prompt.

1. Call `generate_2d_asset` with `type=battle` and `action=refs`. Choose the champion whose motion fits the player's request.
2. Use Gladiator for a short melee strike, Hunter for a bow shot, or Sorcerer for a spell.
3. Select the template and inspect its pages, ground origin and release register index. Page numbers start at zero.
4. Use the original page as the pose reference. The diamond grid shows the ground. Each arrow gives the head and shoulder direction.
5. Call `action=generate` with the template, page, prompt, palette and a new preview name.
6. Use the same design and palette across pages. Supply an approved character image when needed.
7. To process an existing Meshy page, call `action=process` with the template, page, source PNG and palette.
8. Compare the idle and release register poses against the original at the same origin and scale.
9. Call `action=assemble` with the processed pages. Supply clip names for a partial set or omit them for all clips.
10. Use the exported atlas and clip data together. Play the preview and check the clips in the game.

## Agree on the design

For a new champion or Zodiac, use the concept image the player supplies or approves.
If the intended image is unclear, ask which image to use.
If the player needs a concept, use `generate_concept_art` after the player approves the mod proposal.
Describe the subject, silhouette, clothing and identifying objects. Request the concept view specified by the portrait artist.
Show the generated image and wait for approval. If generation is unavailable, ask the player for an image.

Record the approved concept, palette and identifying features under the bound mod directory’s `.preview/` directory.
Give each colour a purpose in the design record. Save a separate palette file with one hex colour per line.
Read the concept and palette files at the workspace paths you will give the artists.
For a champion, record two separate facing instructions.

- **Static artwork.** the working concept, portrait, face crop and champion symbol face screen right.
- **Battle artwork.** the character faces screen lower left in isometric three-quarter perspective from above (`FORWARD_LEFT`).

Reuse the record for later work on the same design. On revisions, correct conflicting directions in the existing design record before sending it to an artist.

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
2. For a new champion, dispatch portraits, gameplay icons and the first battle assignment together with `tasks`.
3. Read the foreground receipts. Open the native-size artwork and compare it with the approved design.
4. Check the priority features across the portrait, symbol and battle poses. Check that the Move icon and release pose communicate the same action.
5. For a revision, send the specific finding and prior file paths to the same profile. If dispatch fails, resolve the cause and retry.

### Commission a full battle set in two calls

Use the following sequence for a new set and for revisions that affect the whole set, including facing changes.

1. Obtain the original idle and release register frames from the chosen champion’s sprite scene. Record its offsets and frame indices.
2. Use matching repository samples when available. Otherwise, extract the corresponding `SpriteFrames` textures from the installed game.
3. Open the extracted images. Give the battle artist their workspace paths and the approved design record.
4. **First call.** Request only the idle pose, the release register pose and their effects-hidden comparison with the template. End the assignment there.
5. Wait for the receipt. The lead agent must open the returned images and the actual template frames before deciding.
6. Compare both poses at 1× with the same tile origin and scene offsets. Use equal zoom for any enlarged view.
7. Hide effects. Check that the body reads as facing lower left and that the release shows a distinct action.
8. Check body size and planted feet against the template. Record the image paths, visual findings and decision in the mod’s preview directory.
9. If either pose fails, return that pose for revision. Repeat the visual review before commissioning more frames.
10. **Second call.** After approval, call `subagent` separately. Give the battle artist the approved key-pose paths and commission the complete set.
11. Build the remaining frames around the approved poses. Compare the integrated idle and release register frames with the approved images.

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

Load the approved battle atlas and clips with the exported frame weights, loop settings and release register index.
For a projectile or impact, check the Move sequence and the intended front or rear layer.
Run `validate_mod` and the [isolated game test](../mod-creator/SKILL.md#test-the-mod-headlessly).
Check the changed button or sprite and an unaffected original. Test target selection, cancellation, movement, release and both facing directions.
If the preview and game differ, check the packaged path and texture binding.
