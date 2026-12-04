---
name: 2d-art
description: Create, replace or check pixel art for champions, Moves, Upgrades, Scrolls and Zodiacs in Attack of the Astrals. This includes battle sprites and effects.
---

# Make art for Attack of the Astrals

For a specification question, give the resource field, pixel dimensions and a matching original sample.
For a mod change, follow the proposal and confirmation steps in [mod-creator](../mod-creator/SKILL.md).

## Get the player's design approval

For a new champion or Zodiac, start with the concept image that the player supplies or approves.
If the player provides the intended design, use that image. If the intended image is unclear, ask which image to use.
If the player needs a concept image, use `generate_concept_art` after the player approves the mod proposal.
Describe the subject, silhouette, clothing and identifying objects. For a champion concept, request a three-quarter view facing screen right.
Show the generated concept image to the player. Wait for approval before choosing the palette or drawing production assets.
If generation is unavailable, ask the player for a concept image.

After confirmation, record the approved concept path, palette and identifying features under the bound mod directory's `.preview/` directory.
List each palette colour in hex and name its use. Identify the features that must remain visible in a small icon.
Give every artist the same concept image, palette and feature list.
For an individual asset that uses an existing approved design, reuse that design record.

## Dispatch AOTA artists

After design approval, the lead agent must call the project `subagent` tool directly for each applicable art task.
Assign each artist a separate working directory under the bound mod’s `.preview/` directory. Artists can use `bash` and `codemode` to create scripts, write editable sources and render previews.
Each artist returns file paths and preview findings in the foreground receipt. The lead agent checks the files and integrates the approved art.

| Asset | Profile | Include in the task | Expected receipt |
| --- | --- | --- | --- |
| Champion portrait, face crop or small champion symbol | [portrait-artist](../../agents/portrait-artist.md) | Concept and palette paths, facing direction and the two priority features. | Portrait, face and symbol paths, crop coordinates, palette and outline colour. |
| Move, Upgrade, Scroll or Zodiac icon | [icon-grid-artist](../../agents/icon-grid-artist.md) | Resource field, gameplay meaning, matching reference PNG and grid, and output block name. | Editable Grid and PNG paths, block name, reference path and native-size preview findings. |
| Champion battle pose or clip | [battle-grid-artist](../../agents/battle-grid-artist.md) | Template champion, equipment hand, foot position, offsets, frame timing and requested frames. | Editable Grid and frame paths, block names, frame durations, loop settings and the release cue where applicable. |

1. Give each artist the approved design record, reference paths, resource field, dimensions and alpha requirements.
2. For one assignment, call `subagent` with `agent` and `task`.
3. For a new champion, batch the independent portrait, gameplay icon and idle key pose requests with `tasks`.
4. Save the portrait recipe. Check the artists’ rendered images at native size.
5. Compare the four right-facing static images with the lower-left idle pose. Check the priority features, colours, silhouette and equipment hand.
6. After the key pose passes review, dispatch the remaining clips to `battle-grid-artist`. Request long clips in bounded frame blocks.
7. Assemble the returned frames into the sprite sheet. Check the sheet and release timing in the game.

For a revision, send the previous work and specific feedback to the same profile.
If dispatch fails, report the reason. Retry after resolving the cause.

## Choose a reference

Identify the subject, the gameplay effect the art should communicate and where the player will see the art.
For a new champion or Zodiac, list the art to create and the existing assets to reuse.
Use the player's design when selecting a reference.

1. Choose an [original sample](../../../reference/art-samples/README.md) for the same use.
2. View the sample at its original pixel dimensions.
3. In [`sources.json`](../../../reference/art-samples/sources.json), match the sample’s relative path to the `file` field.

Each entry identifies the game resource, source texture and crop rectangle.
Animation entries also list the frames in playback order and give their timing.

### Draw on a pixel grid

Use Grid for Move, Upgrade, Scroll and Zodiac icons and for champion battle frames. Use the approved palette for the character.
Use finished player artwork directly when it already fits the requested field.

Before drawing or revising a Grid asset, read the [AOTA Grid format](GRID.md). Draw the named block at the final dimensions.
Keep the editable `.sprite` file in the bound mod directory's `.preview/` directory.
Render each block from the workspace root. Use an existing output directory.

```sh
node tools/art-grid/render.mjs <source.sprite> <block-name> <output.png>
```

### Make the large champion portrait

The portrait artist checks the approved concept first. If the champion faces screen left, make a mirrored working copy.
Keep the supplied image for provenance. Use the right-facing view for the portrait, face crop and small champion icon.
Prepare a transparent crop with the same aspect ratio as the 172 × 212 px portrait.
For loose workspace files, run the portrait converter from the workspace root.
Pass the palette as a text file with one hex colour per line.

```sh
node tools/art-portrait/convert.mjs <portrait-crop.png> <palette.txt> <portrait.png>
```

The converter uses `unfake` to reduce the image to the portrait canvas and apply the palette.
Check the silhouette, edges and identifying features at native size. Correct the source crop if the framing hides a feature.
Crop a 48 × 48 px face from the finished portrait. Record the crop coordinates and preserve the two identifying features.
Use the face crop to make the small champion icon. Select an outline colour from the approved palette.

```sh
node tools/art-portrait/make-symbol.mjs <face.png> <palette.txt> "#RRGGBB" <symbol.png>
```

The tool reduces the face crop with `unfake`. Both small champion and Zodiac symbols require a complete one-pixel outline.
Cover diagonal neighbours. Where a coloured pixel touches the canvas edge, use the outline colour on that pixel.
If the outline joins two features or disappears against an edge, revise the upstream crop and render again.
A finished portrait at the target size can use the same palette check without a reduction.

### Render and compare gameplay icons

The icon artist checks the original PNG and its derived grid for the same resource field.

Render the small Zodiac icon from its Grid source with the same final outline pass.

```sh
node tools/art-portrait/make-symbol.mjs --zodiac <source.sprite> <block-name> <palette.txt> "#RRGGBB" <symbol.png>
```

Check both 16 × 16 px icons on light and dark backgrounds. Inspect each silhouette at the canvas boundary.
For a binary-alpha reference without a grid, run the reference converter. Transparent cells preserve alpha and omit invisible RGB.

```sh
node tools/art-grid/from-png.mjs <sample.png> <sample.sprite>
```
For example, a shield-breaking Scroll could show one shield split by a visible gap.
At 48 × 48 px, check that the gap visibly separates the two shield halves. Leave the Scroll border and level badge to the game.

## Bind the art to its owner

These sizes come from Steam build `27106769`. If the installed resource differs, check its texture field and crop rectangle.

| Asset | Production and binding |
| --- | --- |
| Champion portrait and icons | Use a 172 × 212 px portrait for `portrait_large`. Crop the face for `icon_48x48`. Reduce and outline the face crop for `icon_16x16`. |
| Base Move | Bind a 48 × 48 px icon to `GameSkill.icon_48x48`. A replacement Move can reuse it. |
| Upgrade | Original Upgrades use opaque 24 × 24 px squares in `icon_16x16`. Use the crop dimensions when drawing. |
| Scroll | Bind a 48 × 48 px icon to `GameSpell.icon_48x48`. Original icons have transparent corners and use alpha values 0 and 255. |
| Zodiac | Bind the portrait to `GameSummon.icon_large`. Bind the 16 × 16 px symbol to `GameSummon.icon_16x16`. Choose the portrait canvas from a similar Zodiac. |
| Zodiac Move | Bind a 48 × 48 px icon to `GameSkill.icon_48x48`. The Zodiac portrait, symbol and shared casting effect can serve several Zodiac Moves. |

For exact crop dimensions and alpha measurements, open the guide for the requested asset.
See [champions](../../../docs/champions.md#portraits-and-icons), [Scrolls](../../../docs/scrolls.md#artwork-for-a-scroll), or [Zodiacs](../../../docs/zodiacs.md#texture-slots).

## Animate a champion

Use an original isometric pose for perspective. In this game, `FORWARD_LEFT` maps to the lower-left side of a tile.
Draw each base pose facing screen lower left. Preserve depth through the pose changes.
Show foreshortening, visible top planes and overlapping limbs. A horizontal flip alone cannot produce this perspective.
Choose an original champion with similar release timing. Use that champion’s frame dimensions, foot position, frame durations, offsets and loop settings as the starting point.
Use one pose as the drawing reference for the costume, weapon hand and proportions across frames.

For a new champion, cover the seven clips that all original champions use.

| Gameplay state | Clip and playback |
| --- | --- |
| Standing | Loop `idle_forward`. |
| Moving | Use `dash_forward`. The game moves the champion across the board, so one pose can suffice. |
| Selecting a target | While the player selects a target, loop `cast_forward`. |
| Releasing the Move | Play `release_forward` once. |
| Taking damage | Use `damage_forward`. |
| Mitigating damage | Use `mitigate_forward`. |
| Fallen | Use `dead_forward`. |

Set `release_register_frame` to the frame index where the champion visibly releases the Move. Frame indices start at zero. The Move script controls damage timing.
For each additional clip, identify the event or script that plays it.
The original champion scenes use `FORWARD_LEFT` as the authored direction. The game mirrors the single-sided frames during right-facing playback. Check the weapon hand and offset in both directions.
Build the runtime clips as Godot `SpriteFrames`. Use APNG samples to inspect the poses and timing.
See [animation counts and triggers](../../../docs/champions.md#animation-inventory).

For a projectile or impact, inspect the Move's effect sequence. Keep the effect in its intended front or rear layer.

## Package and bind a PNG

Keep working drawings and previews under `.preview/` in the bound mod directory.
For a mod that ships loose PNG files with GDPatch, the following layout worked in the isolated macOS test.

1. In the mod directory, save the finished PNG at `data/gdpatch/mods/<mod_id>/art/<name>.png`.
2. Read `res://gdpatch/mods/<mod_id>/art/<name>.png` with `FileAccess.get_file_as_bytes`.
3. Decode the PNG bytes with `Image.load_png_from_buffer`.
4. If decoding fails, correct the PNG or its path before continuing.
5. When decoding returns `OK`, create the texture with `ImageTexture.create_from_image`.
6. If the mod changes a shared resource for one owner, give that owner a separate copy.
7. Assign the texture to the field for the requested asset.

## Check the result

1. Check the image dimensions, alpha and crop against the specification for the requested asset.
2. Show the player the finished PNG or an animation preview at the final pixel dimensions.

For an integrated mod, check the result in the game.

1. Run `validate_mod` on the bound mod directory.
2. Follow the [isolated test procedure](../mod-creator/SKILL.md#test-the-mod-headlessly).
3. Check the texture on the changed button or sprite.
4. Check that one original button or sprite still uses its original texture.
5. For a champion animation, test target selection, cancellation, movement, release and changes in facing direction.

If the preview and game show different images, check the packaged path and texture binding.
Report the results of the game checks. Identify any visual checks that still require a visible game session.
