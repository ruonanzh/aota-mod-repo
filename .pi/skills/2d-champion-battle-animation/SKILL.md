---
name: 2d-champion-battle-animation
description: Create a champion's static battle pose from the approved concept, an original idle reference, and the champion's GIMP palette.
---

# Champion battle animation

Use this skill when the player wants a static battle pose for their champion.

## Prepare the static pose

### Choose the inputs

| Input | What to use |
| --- | --- |
| Image 1 | The tool automatically supplies the Bastion idle frame for stance and pixel scale. |
| Image 2 | The approved champion concept at its original size |
| Subject | Optional requirements the player adds to the approved champion concept |
| Palette | The color values from the approved GIMP Palette |

### Build the static pose prompt

**Optional subject.** Add only the player's extra requirements. If there are none, start with the fixed prompt.

Example subject only. Replace this text with the player's extra requirements.

```text
Keep the open shears readable as two broad blades.
```

**Fixed prompt.** Copy this text after the optional subject.

```text
Leave a wide empty band of background above the head: keep the top 30 percent of the canvas completely empty. Draw one full-body isometric pixel-art battle sprite. Give the champion a short, stocky build with broad shoulders, thick arms, short legs and wide boots. Match image 1's isometric view and ready stance. Turn the face, chest and toes diagonally down-left. Match the pixel block size in image 1. Use image 2 for the outfit, face details and equipment. Keep both feet planted.
```

**Palette and edge colors.** Append this block after the fixed prompt. Keep `<palette_colors>` in the prompt.

```text
Use only these colors: <palette_colors>. Use darker shades of each material's own color for thin, broken outlines. Reserve the darkest color for deep shadows and overlaps. Use a solid #FF00FF background.
```

### Generate the static pose

Copy the approved concept and palette into the bound mod's `.preview/` directory. Use the original files.
Use `generate_2d_asset` to generate the static pose.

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

**Example check.** Use the returned `path` for `<pose_png_path>`. Reuse the approved palette.

```json
{
  "action": "check",
  "type": "static_pose",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<pose_png_path>",
  "palette": "your_mods/<mod_directory_name>/.preview/<palette_gpl>"
}
```

1. Review the check result. Compare the body proportions, facing and equipment with the references.
2. Compare the midpoint between the planted feet with the ground origin.
3. Show the player `raw` and `preview` using full workspace-relative paths.
4. Ask the player to approve the full-resolution PNG from `raw`. On approval, record that path for the animation's `first_frame`.

If the player requests a pose change, add their feedback to the optional subject in the current prompt.
Use the same approved concept and palette. Generate the revised pose under a fresh preview name.
Repeat the check and show the new `raw` and `preview` for approval.

If the player wants to change the champion's design, return to [2d-champion-portrait](../2d-champion-portrait/SKILL.md) to revise the concept.
Resume pose generation with the newly approved concept and its palette. Check the new pose and ask for approval again.
