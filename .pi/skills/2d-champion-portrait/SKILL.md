---
name: 2d-champion-portrait
description: Create a champion's concept, shared palette, in-game portrait, 48-pixel face icon and 16-pixel symbol for Attack of the Astrals.
---

# Champion portrait

Use this skill for a new champion's portrait set or a revision to that set. For a specification question, give the slot and dimensions from the table below. For a mod change, follow [mod-creator](../mod-creator/SKILL.md) and work in the bound mod directory.

| Deliverable | Size or file | Game slot or purpose |
| --- | --- | --- |
| Approved concept | Source size | Design reference |
| Champion portrait | 172 × 212 | `portrait_large` |
| Champion face icon | 48 × 48 | Job `icon_48x48` |
| Champion symbol | 16 × 16 | Job `icon_16x16` |
| Champion palette | `palette.gpl` | GIMP Palette shared by the portrait and both icons |

See the [champion art measurements](../../../docs/champions.md#portraits-and-icons) and [original samples](../../../reference/art-samples/README.md).

## Fill in the examples

Replace every value in angle brackets before calling a tool. Use workspace-relative paths for files in the bound mod directory.

| Placeholder | Value |
| --- | --- |
| `your_mods/<mod_directory_name>` | The bound mod directory |
| `<player_reference_png>` | The path to the player's reference PNG |
| `<approved_concept_png>` | The path returned for the approved concept, or the path to the approved player PNG |
| `<concept_preview_name>`, `<portrait_preview_name>`, `<face_preview_name>`, `<symbol_preview_name>` | A new preview name for each output |
| `<portrait_png>`, `<face_icon_png>`, `<symbol_png>` | The PNG paths returned by the portrait, face and symbol calls |
| `<palette_gpl>` | The `palettePath` returned by the portrait call |

Replace the example subject text with the player's subject. Copy the fixed concept prompt text as written.

## 1. Establish the concept

If the player supplies an approved concept, use it as the concept. For a new concept, use the player's description, reference image, or both. Record the champion's silhouette, face, clothing, equipment and two features that must survive at icon size.

Call `generate_2d_asset` with `action=generate` and `type=concept`. When the player supplies a reference PNG, pass it as `playerRef`. Show the full-size concept PNG for approval. Use the approved concept PNG as the source for the portrait crop.

### Build the concept prompt

Join the subject text and the fixed style and framing text in this order.

```text
<subject from the player's input> <fixed cartoon style and framing>
```

| Player input | How to write the subject |
| --- | --- |
| Description only | Name the features and equipment the player describes. |
| Reference image only | Use one sentence that takes the champion's appearance and equipment from image 1. |
| Description and reference image | State which features to keep from image 1. Apply the player's requested changes to those features. |

Append this text as written for all three cases.

```text
Draw one champion in a 2D cartoon style with simple shapes, a clear silhouette and flat colors. Frame the champion from the waist up in three-quarter view. Turn the face and torso toward the right edge of the image. Center the champion within the middle 75% of the canvas width and the middle 80% of its height. Keep the whole head and both shoulders visible. Show enough torso below the shoulders for a portrait crop. Keep equipment close to the body. The background must be fully transparent, including all empty space around the champion and equipment.
```

The concept tool requests a 3:4 canvas with a transparent background. The central area leaves room to crop the portrait. Check the returned PNG for transparent space around the champion. Check that the face and torso both point toward screen right.

### Worked examples

The following examples show the subject text. Append the fixed text to each subject when building the final prompt.

- **Description only.** `A short-haired tailor with an ivory half-mask, a midnight coat, silver shears and one teal thread.`
- **Reference image only.** `Use the champion's appearance and equipment from image 1.`
- **Description and reference image.** `Keep the short dark hair, ivory half-mask and high-collared coat from image 1. Add silver shears and one teal thread.`

**Complete call with a description and a reference image**

```json
{
  "action": "generate",
  "type": "concept",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<concept_preview_name>",
  "playerRef": "<player_reference_png>",
  "prompt": "Keep the short dark hair, ivory half-mask and high-collared coat from image 1. Add silver shears and one teal thread. Draw one champion in a 2D cartoon style with simple shapes, a clear silhouette and flat colors. Frame the champion from the waist up in three-quarter view. Turn the face and torso toward the right edge of the image. Center the champion within the middle 75% of the canvas width and the middle 80% of its height. Keep the whole head and both shoulders visible. Show enough torso below the shoulders for a portrait crop. Keep equipment close to the body. The background must be fully transparent, including all empty space around the champion and equipment."
}
```

## 2. Crop the portrait and record its palette

1. Open the approved concept PNG and choose a crop. Keep the face and shoulders clear against transparency.
2. Use an in-bounds crop of `[x, y, 172*k, 212*k]`. Use the same positive integer `k` for both dimensions.
3. Call `generate_2d_asset` with `action=process`, `type=champion_portrait`, the approved concept as `source` and the chosen `crop`.
4. If the player supplies a GIMP Palette, pass its path as `palette`.
5. Otherwise, leave `palette` out. The tool uses unfake to shrink the crop and derive colors from visible pixels.
6. Check the 172 × 212 PNG at native size. Check for transparency and a recognizable face.
7. Keep both output paths. Use the PNG at `path` and the exported `palette.gpl` at `palettePath`.
8. Run the [portrait check](#check-each-game-image) before using the portrait to make the icons.

This example uses a three-times crop of 516 × 636 at `(64, 80)`. Replace the coordinates and multiplier with your selection.

```json
{
  "action": "process",
  "type": "champion_portrait",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<portrait_preview_name>",
  "source": "<approved_concept_png>",
  "crop": [64, 80, 516, 636]
}
```

If the crop cuts a feature, choose another crop from the approved concept and process it under a new preview name.

## 3. Derive both icons

1. Open the finished portrait and choose the 48 × 48 face crop. Keep the champion's primary face feature in the crop.
2. Record its top-left pixel. Call `generate_2d_asset` with `action=process` and `type=champion_face`.
3. Pass the finished portrait as `source` and `[x, y, 48, 48]` as `crop`.
4. Use the finished face icon as `source` for `action=process` and `type=champion_symbol`.
5. Pass the portrait call's `palette.gpl` to both icon calls. Unfake shrinks the face 3:1. The tool adds a 1-pixel pure black outline.
6. Inspect both icons at native size. If a feature disappears, choose a new face crop and process both icons again.
7. Run the [face and symbol checks](#check-each-game-image) before delivery.

If the symbol has no transparent background, choose a face crop with more visible silhouette. If the face icon must stay opaque, isolate the head on a transparent 48 × 48 working copy for the symbol.

For example, if the chosen face starts at `(42, 43)`, use the following calls. Replace the crop origin with the coordinates measured on the current portrait.

```json
{
  "action": "process",
  "type": "champion_face",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<face_preview_name>",
  "source": "<portrait_png>",
  "crop": [42, 43, 48, 48],
  "palette": "<palette_gpl>"
}
```

```json
{
  "action": "process",
  "type": "champion_symbol",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<symbol_preview_name>",
  "source": "<face_icon_png>",
  "palette": "<palette_gpl>"
}
```

## Check each game image

Call `generate_2d_asset` with `action=check` for each finished PNG. Use the `type` for its game slot. Pass the shared `palette.gpl` to all three checks.

| Type | What the tool checks |
| --- | --- |
| `champion_portrait` | 172 × 212 dimensions, visible pixels, transparent background and visible colors in the palette |
| `champion_face` | 48 × 48 dimensions, visible pixels and visible colors in the palette |
| `champion_symbol` | 16 × 16 dimensions, binary alpha, a visible symbol with transparent space, and a complete pure black outline. Visible colors must match the palette or the `#000000` outline. |

```json
{
  "action": "check",
  "type": "champion_portrait",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<portrait_png>",
  "palette": "<palette_gpl>"
}
```

```json
{
  "action": "check",
  "type": "champion_face",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<face_icon_png>",
  "palette": "<palette_gpl>"
}
```

```json
{
  "action": "check",
  "type": "champion_symbol",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<symbol_png>",
  "palette": "<palette_gpl>"
}
```

If the size or palette check fails, correct the source or processing options. Run the check again on the new output. For a failed symbol outline or alpha check, reprocess the symbol from the 48 × 48 face image.

## Integrate the champion textures

If the player asks for integration, copy the three checked PNGs into the mod's package. Keep the concept and palette with the working files in `.preview/`.

| Packaged path in the mod directory | Field on `GameChampionJob` |
| --- | --- |
| `data/gdpatch/mods/<mod_id>/art/portrait.png` | `portrait_large` |
| `data/gdpatch/mods/<mod_id>/art/face.png` | `icon_48x48` |
| `data/gdpatch/mods/<mod_id>/art/symbol.png` | `icon_16x16` |

Use the manifest's `id` as `mod_id`. Add this binding code to the mod script and pass the intended champion job. For a new champion or variant, bind the textures to its own job before registration. For a requested replacement, bind only the target champion job.

```gdscript
func _load_champion_texture(path: String, size: Vector2i) -> ImageTexture:
    if not FileAccess.file_exists(path):
        push_error("Missing champion texture: " + path)
        return null
    var image := Image.new()
    if image.load_png_from_buffer(FileAccess.get_file_as_bytes(path)) != OK:
        push_error("Invalid champion PNG: " + path)
        return null
    if image.get_size() != size:
        push_error("Wrong champion texture size: " + path)
        return null
    return ImageTexture.create_from_image(image)

func bind_champion_art(job: GameChampionJob, mod_id: String) -> bool:
    var art_dir := "res://gdpatch/mods/%s/art/" % mod_id
    var portrait := _load_champion_texture(art_dir + "portrait.png", Vector2i(172, 212))
    var face := _load_champion_texture(art_dir + "face.png", Vector2i(48, 48))
    var symbol := _load_champion_texture(art_dir + "symbol.png", Vector2i(16, 16))
    if portrait == null or face == null or symbol == null:
        return false
    job.portrait_large = portrait
    job.icon_48x48 = face
    job.icon_16x16 = symbol
    return true
```

Check that `bind_champion_art` returns true before continuing. If it fails, correct the reported PNG path or dimensions.

### Check the bound champion in game

1. Run `validate_mod` on the bound mod directory. Fix each reported problem before running the isolated game.
2. Write a probe under the bound mod's `.preview/` directory. Look up the loaded job by champion ID.
3. Check that all three job fields have the expected dimensions. Compare each bound texture's RGBA pixels with its packaged PNG.
4. Ignore RGB values under fully transparent pixels in the comparison. Check alpha for every pixel.
5. Check the game controls below. Switch to an unaffected champion and back. Confirm both champions retain their own textures.

| Image | Game control to check |
| --- | --- |
| 172 × 212 portrait | In the champion history panel, check that `portrait.texture` matches the PNG bound to `portrait_large`. |
| 48 × 48 face | In the team picker, check both the normal icon and selected icon against `icon_48x48`. |
| 16 × 16 symbol | In the champion codex, use an unlocked champion and check the tab icon against `icon_16x16`. |

Run the probe from the workspace root. Replace `<mod_directory_name>` with the bound directory name.

```sh
node tools/headless-test/run.mjs --mod-dir "your_mods/<mod_directory_name>" --probe "your_mods/<mod_directory_name>/.preview/check-portrait.gd"
```

Print `CHECK PASS` after the probe checks the bindings and controls. Print `CHECK FAIL` with the mismatched field or control if a check fails. Report visible layout separately if the run was headless.

## Deliver the portrait set

Show the player the approved concept, portrait, face icon and symbol. Deliver the four PNGs and the shared `palette.gpl`. Compare the three game textures with original samples at native size.

Check the 16 × 16 symbol on light and dark backgrounds. Inspect the black outline around diagonal edges. For an integrated mod, report the measured bindings and the game test log.
