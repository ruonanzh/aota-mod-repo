---
name: 2d-champion-battle-animation
description: Create a champion's static battle pose from the approved concept, an original idle reference, and the champion's GIMP palette.
---

# Champion battle animation

Use this skill for a champion's static battle pose. Start with the approved champion concept and its GIMP palette.

## Prepare the static pose

### Choose the inputs

Use the approved champion concept and its GIMP Palette. The tool supplies the Bastion idle frame as image 1.

| Input | What to use |
| --- | --- |
| Image 1 | The Bastion idle frame on a 1200 × 1020 canvas |
| Image 2 | The approved champion concept at its original size |
| Subject | Optional requirements the player adds to the approved champion concept |
| Palette | The color values from the approved GIMP Palette |

The tool sends the 1200 × 1020 reference and requests a 1200 × 1020 image.
The tool crops 180 pixels of top margin for the 80 × 56 preview.
If the crop would remove visible artwork, the tool returns the full-resolution original for review.

### Build the static pose prompt

**Optional subject.** Add only the player's extra requirements. If there are none, start with the fixed prompt.

Example subject only. Replace this text with the player's extra requirements.

```text
Keep the open shears readable as two broad blades.
```

**Fixed prompt.** Copy this text after the optional subject.

```text
Draw one full-body isometric pixel-art battle sprite. Give the champion a short, stocky build with broad shoulders, thick arms, short legs and wide boots. Match image 1's isometric view and ready stance. Turn the face, chest and toes diagonally down-left. Match the pixel block size in image 1. Use image 2 for the outfit, face details and equipment. Keep both feet planted.
```

**Palette and edge colors.** Append this block after the fixed prompt. Keep `<palette_colors>` in the prompt. The tool inserts the hexadecimal colors from the approved GIMP Palette.

```text
Use only these colors: <palette_colors>. Use darker shades of each material's own color for thin, broken outlines. Reserve the darkest color for deep shadows and overlaps. Use a solid #FF00FF background.
```

### Generate the static pose

Copy the approved concept and palette into the bound mod's `.preview/` directory. Use the original files.
Call `generate_2d_asset` with `type=static_pose` and `action=generate`.
The tool sends image 1 and the approved concept to the selected Ark site.

The tool returns these two pose images.

| Field | Image | Use |
| --- | --- | --- |
| `raw` | 1200 × 1020 generated PNG before unfake | Ask the player to approve this image for the animation's `first_frame`. |
| `path` | 80 × 56 PNG after unfake | Inspect the game-size result and pass this path as `source` to `action=check`. |

The additional `preview` image shows the game-size pose beside the original game sprite.

**Example call.** Replace the angle-bracket values. Use a new preview name. Supply the prompt assembled from the blocks above.

```json
{
  "action": "generate",
  "type": "static_pose",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<pose_preview_name>",
  "playerRef": "your_mods/<mod_directory_name>/.preview/<approved_concept_png>",
  "palette": "your_mods/<mod_directory_name>/.preview/<palette_gpl>",
  "prompt": "<assembled_static_pose_prompt>"
}
```

### Check the pose and obtain approval

Call `generate_2d_asset` with `action=check` and `type=static_pose`. Pass the 80 × 56 PNG from `path` as `source`. Reuse the approved palette.

**Example check.** Use the `path` returned by generation for `<pose_png_path>`.

```json
{
  "action": "check",
  "type": "static_pose",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<pose_png_path>",
  "palette": "your_mods/<mod_directory_name>/.preview/<palette_gpl>"
}
```

1. Read the size, transparency and palette check.
2. Compare the pose with the original at the same scale. Use the reported ground origin to check the midpoint between the planted feet.
3. Read the visible bounds as the extent of the artwork, including equipment.
4. Show the player the `raw` PNG and the game-size comparison in `preview`. Use full workspace-relative paths.
5. Ask the player to approve the 1200 × 1020 PNG from `raw`. Record its path.
6. Pass the approved `raw` PNG to `first_frame` when generating an animation.
