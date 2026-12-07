---
name: 2d-champion-battle-animation
description: Create a champion's static battle pose from the approved concept, an original idle reference, and the champion's GIMP palette.
---

# Champion battle animation

Use this skill for a champion's static battle pose. Start with the approved champion concept and its GIMP palette.

## Prepare the static pose

### Choose the inputs

Use the approved champion concept and its GIMP Palette. The tool supplies the Gladiator idle frame with a red ground plane as image 1.

| Input | What to use |
| --- | --- |
| Image 1 | The Gladiator idle frame with a red ground plane centered on the ground origin |
| Image 2 | The approved champion concept at its original size |
| Subject | Optional requirements the player adds to the approved champion concept |
| Palette | The color values from the approved GIMP Palette |

The tool sends the 1200 × 840 idle reference and requests a 1200 × 840 image. It exports an 80 × 56 pose.

### Build the static pose prompt

**Optional subject.** Add only the player's extra requirements. If there are none, start with the fixed prompt.

Example subject only. Replace this text with the player's extra requirements.

```text
Keep the open shears readable as two broad blades.
```

**Fixed prompt.** Copy this text after the optional subject.

```text
Draw one full-body isometric pixel-art battle sprite. Give the champion a short, stocky build with broad shoulders, thick arms, short legs and wide boots. Match image 1's isometric view and ready stance. Turn the face, chest and toes diagonally down-left. Match the pixel block size in image 1. Use image 2 for the outfit, face details and equipment. Plant both feet on the red ground plane in image 1. Place the midpoint between both foot contacts over the center of the red plane. Omit the red plane from the output.
```

**Palette and edge colors.** Append this block after the fixed prompt. Keep `<palette_colors>` in the prompt. The tool inserts the hexadecimal colors from the approved GIMP Palette.

```text
Use only these colors: <palette_colors>. Use darker shades of each material's own color for thin, broken outlines. Reserve the darkest color for deep shadows and overlaps. Use a solid #FF00FF background.
```

### Generate the static pose

Copy the approved concept and palette into the bound mod's `.preview/` directory. Use the original files.
Call `generate_2d_asset` with `type=static_pose` and `action=generate`.
The tool sends image 1 and the approved concept to the selected Ark site.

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

### Align the full-resolution pose

Open the full-resolution PNG returned as `raw`. Compare it with the [Gladiator placement guide](../../../reference/animation-templates/gladiator-idle-anchor-1200x840.png).
Both images are 1200 × 840. The guide marks the ground origin at (570, 570).
Identify both planted feet in the generated image. Select one visible contact pixel near the center of each sole.
Measure each point from the top left of the full-resolution image.

If the midpoint differs from the ground origin, call `generate_2d_asset` with `action=process` and `type=static_pose`.
Pass the full-resolution PNG as `source`. Pass both contact points as `feet`. Reuse the approved palette.
The tool rounds the midpoint to the nearest pixel. It moves a full-resolution copy to put that midpoint on the ground origin.
It rebuilds the game-size pose and comparison preview from that copy.

**Example alignment.** Replace the source, name and palette values. Replace both example points with the measured contacts.

```json
{
  "action": "process",
  "type": "static_pose",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<aligned_pose_preview_name>",
  "source": "<full_resolution_pose_png>",
  "feet": [[475, 666], [742, 672]],
  "palette": "your_mods/<mod_directory_name>/.preview/<palette_gpl>"
}
```

If the midpoint matches the ground origin, keep the generated full-resolution PNG and its preview.

### Check the pose and obtain approval

Call `generate_2d_asset` with `action=check` and `type=static_pose`. Pass the generated pose as `source`. Reuse the approved palette.

**Example check.** Use the `path` returned by generation or alignment for `<pose_png_path>`.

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
4. Show the full-resolution PNG returned as `raw` and its comparison preview. Use full workspace-relative paths.
5. Ask the player to approve the specific full-resolution PNG. Record its path.
6. Use that exact PNG as the `first_frame` input for the remaining animations.
