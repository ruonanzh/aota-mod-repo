---
name: 2d-champion-portrait
description: Read the mod-creator skill before opening this skill. Create a champion's concept, shared palette, in-game portrait, 48-pixel face icon and 16-pixel symbol for Attack of the Astrals.
---

# Champion portrait

Read [mod-creator](../mod-creator/SKILL.md) first.

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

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
| `<selected_champion_id>` | The style ID selected from the original portrait index below |
| `<player_reference_image>` | Original filename of the player's JPG, JPEG, PNG or WebP image, including its extension |
| `<approved_concept_png>` | The path to the exact concept PNG that the player approved for the portrait and icons |
| `<concept_to_revise_png>` | Workspace-relative path to the current concept PNG in the bound mod directory |
| `<concept_preview_name>`, `<portrait_preview_name>`, `<face_preview_name>`, `<symbol_preview_name>` | A new preview name for each output |
| `<portrait_png>`, `<face_icon_png>`, `<symbol_png>` | The PNG paths returned by the portrait, face and symbol calls |
| `<symbol_source_png>` | The finished face icon or a transparent 48 × 48 head study from the finished portrait |
| `<palette_gpl>` | The `palettePath` returned by the portrait call |

Replace the example subject text with the player's subject. Copy the fixed concept prompt text as written.

## 1. Establish the concept

If the player names a supplied PNG as the approved concept for the portrait and icons, use that PNG directly. For a new concept, record the player's appearance, equipment, colors and identifying features. Select one original portrait below whose pixel clusters and shading suit the subject. Open the PNG to check the match. Choose by material, silhouette or lighting across the full roster. The color descriptions below identify the original artwork and illustrate its light and shadow. Use the player's description and player reference to choose the new champion's colors, appearance and equipment.

### Original champion portrait style index

Each link opens the actual Meshy style reference for that champion in game build 27106769. Each original 172 × 212 portrait uses 6× nearest-neighbor enlargement to reach 1032 × 1272. The enlarged portrait starts at (60, 132) on a transparent 1152 × 1536 canvas. Pass the linked champion ID as `styleRef`. The tool sends that PNG as image 1. Copy the original chat attachment to `your_mods/<mod_directory_name>/.preview/<player_reference_image>`. Keep its original format. Pass the workspace-relative path to the copy as `playerRef`. The tool sends the player reference as image 2.

| Style ID and enlarged PNG | Original colors, pixel clusters and shading |
| --- | --- |
| [acolyte](../../../reference/champion-portrait-style/acolyte.png) | Deep crimson hood and robes frame a rose-pink profile. Near-black red folds contrast with the pink light around the raised hand. |
| [architect](../../../reference/champion-portrait-style/architect.png) | Orange cap and rust-brown puffed sleeves use broad cloth shadows. A teal-edged orange ribbon curves around the raised hand and waist. |
| [bastion](../../../reference/champion-portrait-style/bastion.png) | Ochre-gold helmet and plate against a dark brown beard and shadows. Pale yellow highlights and a bright cyan arc separate the forward arm from the chest. |
| [bombard](../../../reference/champion-portrait-style/bombard.png) | Copper-orange armor, a charcoal plume and a dark blue-gray metal ball. Deep brown shadows separate the chain, hands and overlapping plates. |
| [butcher](../../../reference/champion-portrait-style/butcher.png) | A pale lavender raised arm arches above a blue-black face. Violet energy and a dark pole contrast with broad pale muscle groups. |
| [druid](../../../reference/champion-portrait-style/druid.png) | Olive and yellow-green leaves cross pale blond hair. Dark olive robe folds frame the small brown bird near the chest. |
| [gladiator](../../../reference/champion-portrait-style/gladiator.png) | Dark brown antlers rise above ochre hair and a bronze-brown helmet. Brown arm armor stands out against a deep green tunic. |
| [hunter](../../../reference/champion-portrait-style/hunter.png) | Bright cyan-blue fur rims a deep teal coat. A reddish-brown bow and fine warm-colored string frame the open side of the pose. |
| [oracle](../../../reference/champion-portrait-style/oracle.png) | Pale pink and lilac curls frame a dark brown face. Deep teal sleeves and blue hands enclose a bright cyan-and-white swirling orb. |
| [sorcerer](../../../reference/champion-portrait-style/sorcerer.png) | Warm brown skin and ochre cloth contrast with blue-black hair. Thin cyan lightning breaks across the dark torso shadows and leads to the open hand. |
| [templar](../../../reference/champion-portrait-style/templar.png) | Pale pink plate catches light above plum shadows. A crimson plume curves behind the helmet and a dark red weapon crosses the shoulder. |
| [tyrant](../../../reference/champion-portrait-style/tyrant.png) | Indigo and near-black violet armor form pointed shoulders around a bright magenta orb. Dark claws overlap the orb and pale pink accents mark the weapon. |

### Build the concept prompt

Write the subject in English, then append the fixed text below verbatim. For text alone, describe the player's character and colors. For a player image alone, use `Use the character design, equipment and colors from image 2.` For both, identify the features to keep from image 2 and apply the player's requested changes.

If the prompt uses image 2, add this sentence after the subject and before the fixed text.

```text
Keep the subject's colors from image 2 except where the description specifies a color change.
```

```text
Draw a waist-up game pixel-art portrait. Match the pixel scale of image 1. Group light and shadow into a few broad, connected shapes. Use small highlights sparingly. Use the character design and colors described above. Turn the face and torso three-quarters toward screen right. Keep the head and signature equipment inside the portrait area. Paint the champion’s solid forms with opaque colors, including their shadows.
```

The tool sends `aspect_ratio: "3:4"` and `background: "opaque"`. Inspect the returned dimensions, transparent space and right-facing three-quarter pose. Use the light and dark background check below before presenting the concept for approval.

**Example call — description only.** Replace the sample subject with the player’s description. Set `styleRef` to the ID you select from the original portrait index.

```json
{
  "action": "generate",
  "type": "concept",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<concept_preview_name>",
  "styleRef": "<selected_champion_id>",
  "prompt": "A young harbor knight with short chestnut hair, light gray steel armor, a sea-blue cloak, a brass lighthouse badge and a small square shield. Draw a waist-up game pixel-art portrait. Match the pixel scale of image 1. Group light and shadow into a few broad, connected shapes. Use small highlights sparingly. Use the character design and colors described above. Turn the face and torso three-quarters toward screen right. Keep the head and signature equipment inside the portrait area. Paint the champion’s solid forms with opaque colors, including their shadows."
}
```

**Example call — description and player reference.** Describe what to keep from the player’s image and what to change. Choose a matching `styleRef` and pass the player’s image as `playerRef`.

```json
{
  "action": "generate",
  "type": "concept",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<concept_preview_name>",
  "styleRef": "<selected_champion_id>",
  "playerRef": "your_mods/<mod_directory_name>/.preview/<player_reference_image>",
  "prompt": "Keep the short dark hair, ivory half-mask and midnight coat from image 2. Add silver shears and one teal thread. Keep the subject's colors from image 2 except where the description specifies a color change. Draw a waist-up game pixel-art portrait. Match the pixel scale of image 1. Group light and shadow into a few broad, connected shapes. Use small highlights sparingly. Use the character design and colors described above. Turn the face and torso three-quarters toward screen right. Keep the head and signature equipment inside the portrait area. Paint the champion’s solid forms with opaque colors, including their shadows."
}
```

### Confirm the concept before making game art

This step applies to concepts from text, a player reference image, or both. A player reference image starts the design unless the player explicitly approves it as the final concept.

1. Show the full-size concept PNG with its preview name. If you show several versions, label each one.
2. Ask which version to use for the portrait and both icons. End the turn and wait for the player's reply.
3. Start the portrait, palette and icons only after the player explicitly approves a specific image for that work.
4. If the player asks for changes, follow [Revise or regenerate the concept](#revise-or-regenerate-the-concept). Ask for approval of the new version.
5. If the reply leaves the choice unclear, ask which version to use. An earlier approval applies only to that image.

### Revise or regenerate the concept

If the player wants to keep the design and change specific details, use the current concept PNG as `playerRef`. Keep the same `styleRef` unless the player requests a different style. In the prompt, identify image 2 as the current concept and specify what to change and what to retain. The tool sends both images to Meshy for a new image-to-image task.

For a fresh interpretation, use the original inputs and the updated brief. For text only, pass the updated prompt and `styleRef`. For a player image, use the original attachment copy as `playerRef` and add the player's changes to the prompt. Choose a different `styleRef` if the requested style changes.

Use a fresh preview name in either case. Use `taskId` only to retrieve the result of the same generation task. Keep the prior preview available for comparison. Repeat the transparency check and show the new concept for approval.

**Example of a revision to the current concept**

```json
{
  "action": "generate",
  "type": "concept",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<concept_preview_name>",
  "styleRef": "<selected_champion_id>",
  "playerRef": "<concept_to_revise_png>",
  "prompt": "Use image 2 as the current concept. Change the cloak to deep navy. Keep the face, half-mask, coat and silver shears from image 2. Keep the subject's colors from image 2 except where the description specifies a color change. Draw a waist-up game pixel-art portrait. Match the pixel scale of image 1. Group light and shadow into a few broad, connected shapes. Use small highlights sparingly. Use the character design and colors described above. Turn the face and torso three-quarters toward screen right. Keep the head and signature equipment inside the portrait area. Paint the champion’s solid forms with opaque colors, including their shadows."
}
```

### Check for unintended transparency

Composite the same PNG over a light background (#EBE5D9) and a dark background (#253542). Place both previews side by side. Keep the transparent PNG as the deliverable. Check the concept before approval and the 172 × 212 portrait at native size after unfake. Look inside the silhouette, especially in shadowed materials and overlapping forms. If a solid area takes on the background color, identify the location and correct the concept before accepting the portrait. Respect deliberate openings and any translucency in the player's design. Repeat both previews after a correction.

## 2. Crop the portrait and record its palette

1. Open the exact PNG approved in [Confirm the concept](#confirm-the-concept-before-making-game-art). Keep the face and shoulders clear in the crop.
2. Use an in-bounds crop of `[x, y, 172*k, 212*k]`. Use the same positive integer `k` for both dimensions.
3. Call `generate_2d_asset` with `action=process`, `type=champion_portrait`, the approved concept as `source` and the chosen `crop`.
4. If the player supplies a GIMP Palette, pass its path as `palette`.
5. Otherwise, leave `palette` out. The tool uses unfake to shrink the crop and derive colors from visible pixels.
6. Check the 172 × 212 PNG at native size. Compare the portrait on the two backgrounds in [Check for unintended transparency](#check-for-unintended-transparency). Check that the face remains recognizable.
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
4. Find the champion selected for `styleRef` in the [original crop table](../../../docs/champions.md#portraits-and-icons). For an approved player concept, select a comparable original champion if needed.
5. Crop its 16 × 16 symbol from the [original symbol atlas](../../../reference/champion-symbols.png) at the listed small icon coordinates. Use this symbol to judge head size and visible outline.
6. Choose the first framing against the selected original symbol. Use the finished face icon or frame a head crop from the portrait on a 48 × 48 canvas. Preserve the source pixels, transparency and proportions when framing.
7. Process the selected 48 × 48 source with `action=process` and `type=champion_symbol`. Pass the portrait's `palette.gpl` to both icon calls. Unfake reduces the symbol source 3:1. The tool adds the pure black outline.
8. Check the first 16 × 16 output. Show that exact PNG beside the selected original before making another version.

### Match the original symbol at 16 × 16

Show the player both symbols side by side at native size on light and dark backgrounds. Compare the size of the face, the facing direction and the identifying features. Enlarge both by the same integer factor with nearest-neighbor sampling to inspect individual pixels.

Count visible pixels in each finished symbol, including the black outline (`alpha > 0`, out of 256). Use the selected original's count as a guide. For example, the approved stargazer fills 228 pixels and Oracle fills 241. Both the count and the head shape matter.

If the face looks small or square, point to the difference on the comparison and suggest a specific framing change. Wait for the player to approve that change before reprocessing.

Use a fresh preview name for an approved crop. Let unfake reduce it and the tool draw the black outline. Keep the symbol free of manual pixel edits. Check the new PNG and show the same comparison.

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
  "source": "<symbol_source_png>",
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

For a portrait or face that fails its size or palette check, correct the source or processing options and check again. For a failed symbol check, show the first output beside the original, explain the failure and suggest a correction. Wait for player approval before another attempt.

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

Include the side-by-side comparison of the delivered symbol and the selected original at native size on both backgrounds. Check the black outline along diagonal edges. For an integrated mod, report the measured bindings and the game test log.
