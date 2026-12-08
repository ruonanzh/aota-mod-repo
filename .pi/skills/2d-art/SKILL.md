---
name: 2d-art
description: Read the mod-creator skill before opening this skill. Create, replace or check pixel art for champions, Moves, Upgrades, Scrolls and Zodiacs in Attack of the Astrals. This includes battle sprites and effects.
---

# Direct art for Attack of the Astrals

Read [mod-creator](../mod-creator/SKILL.md) first.

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

For a specification question, give the resource field, pixel dimensions and a matching original sample.
Use the guides for [champions](../../../docs/champions.md), [Scrolls](../../../docs/scrolls.md) and [Zodiacs](../../../docs/zodiacs.md).
For a mod change, follow the proposal and confirmation steps in [mod-creator](../mod-creator/SKILL.md).

## Create static artwork

For champion concepts, portraits, faces and symbols, follow [Champion portrait](../2d-champion-portrait/SKILL.md).
For champion Moves and Upgrades, follow [Champion icons](../2d-champion-icon/SKILL.md).
For champion and common Scrolls, follow [Champion and common Scrolls](../2d-champion-scroll/SKILL.md).
For Zodiac concepts, portraits and symbols, follow [Zodiac portrait](../2d-zodiac-portrait/SKILL.md).
For Zodiac Move icons, follow [Zodiac Move](../2d-zodiac-move/SKILL.md).
For other static artwork, use this section and then follow [Integrate AOTA artwork](#integrate-aota-artwork).
For a champion's static battle pose or battle animations, follow [Champion battle animation](../2d-champion-battle-animation/SKILL.md).
For effects, follow [Create Move effects](#create-move-effects).

1. To list original references for a static icon or portrait, use `generate_2d_asset` with `action=refs` and that slot type.
2. Choose a same-slot original for composition and pixel grain. Use the player's palette or the approved character palette.
3. Send a short English prompt to Ark. Identify the style reference, palette swatch and any character reference by their input order.
4. Specify the reference canvas, pixel block size and margins returned for the slot.
5. Call `action=generate` with the bound mod directory, a new preview name, slot type, prompt and palette.
6. Open the raw PNG and the finished asset. Compare the result against the original at native size.
7. Use `action=process` with a new name to change local processing. Use `action=check` to inspect an existing PNG.

For a champion face or champion symbol, the player can supply a character reference or request a direct drawing.

## Agree on the design

For a new champion, use the concept image the player supplies or approves. For a new Zodiac, follow [Zodiac portrait](../2d-zodiac-portrait/SKILL.md).
If the intended image is unclear, ask which image to use.
If the player needs a concept, use `generate_2d_asset` with `action=generate` and `type=concept` after the player approves the mod proposal.
Describe the subject, silhouette, clothing, identifying objects and the view needed for the asset.
Show the generated image and wait for approval. If generation is unavailable, ask the player for an image.

Record the approved concept, palette and identifying features under the bound mod directory’s `.preview/` directory.
Give each colour a purpose in the design record. Save a separate palette file with one hex colour per line.
Check the concept and palette before generating artwork.
For a champion, record two separate facing instructions.

- **Static artwork.** the working concept, portrait, face crop and champion symbol face screen right.
- **Battle artwork.** the character faces screen lower left in isometric three-quarter perspective from above (`FORWARD_LEFT`).

Reuse the record for later work on the same design. On revisions, correct conflicting directions in the existing design record before generating the next version.

## Create Move effects

1. Check the Move sequence and the original effect scene for its texture regions, timing and draw layers.
2. Reuse the matching effect or bind the player's PNG to the intended layer.
3. Check the effect in game at the Move's release cue and in both facing directions.

## Review the delivery

Follow the [integration and game checks](#integrate-aota-artwork) for a mod.
For a new champion, show the concept and finished assets together. Include a playable preview of the bound clips at game speed.
For an individual asset, show its finished PNG or animation. Report in-game results and any pending visual checks.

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
