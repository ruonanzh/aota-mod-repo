---
name: 2d-champion-battle-animation
description: Create a champion's static battle pose from the approved concept, an original idle reference, and the champion's GIMP palette.
---

# Champion battle animation

Use this skill for a champion's static battle pose. Start with the approved champion concept and its GIMP palette.

## Prepare the static pose

### Choose the inputs

Use the approved champion concept and its GIMP Palette. The tool supplies the original Gladiator idle frame as image 1.

| Input | What to use |
| --- | --- |
| Image 1 | The original Gladiator idle first frame supplied by the tool |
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

1. Open the processed pose. The tool removes the background color and applies unfake with the approved palette.
2. Check that every visible pixel uses a color from the approved palette. Check that the background is transparent.
3. Compare the pose with the original at the same scale. Check the body proportions, facing, equipment silhouette and foot placement.
4. Show the returned comparison preview to the player. Use its full workspace-relative path. Ask the player to approve a specific version.
5. Start the remaining animations after the player approves the static pose.
