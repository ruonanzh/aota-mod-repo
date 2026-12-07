---
name: 2d-champion-battle-animation
description: Create a champion's static battle pose, eight-frame idle loop, and single-frame charge, guard, hit, and fallen poses.
---

# Champion battle animation

Use this skill when the player wants a static battle pose, an idle loop, or a single-frame action for their champion.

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
3. Render and open the starting frame design card. Check the concept, palette, raw PNG, and comparison with Bastion.
4. Show `raw`, `preview`, and the design card in the same reply. Use full workspace-relative paths.
5. Ask the player to approve the full-resolution PNG from `raw`. On approval, record that path for the animation's `first_frame`.

**Example card command.** Use the preview directory that contains the current `raw` and `path`.
Replace the angle-bracket values with the bound mod directory, tool output directory, and champion name.

```sh
node tools/art-card/render-battle-review.mjs --job "your_mods/<mod_directory_name>/.preview/<static_pose_job>" --name "<champion_name>"
```

If the player requests a pose change, add their feedback to the optional subject in the current prompt.
Use the same approved concept and palette. Generate the revised pose under a fresh preview name.
Repeat the check and show the new `raw`, `preview`, and design card for approval.

If the player wants to change the champion's design, return to [2d-champion-portrait](../2d-champion-portrait/SKILL.md) to revise the concept.
Resume pose generation with the newly approved concept and its palette. Check the new pose and ask for approval again.

## Create single-frame actions

Start after the player approves the full-resolution PNG for the starting frame.
Use the approved `raw` PNG as image 1 and as the only image reference.
Keep the approved champion palette for local processing.
Generate one image for each requested action.

### Build the action prompt

1. Start with the player's extra requirements if they gave any.
2. Copy the fixed line for the requested action.
3. Append the shared fixed prompt.

| Pose | Game slot | Fixed action line |
| --- | --- | --- |
| Charge | `dash_forward` | Show the champion charging diagonally down-left, leaning forward with a long stride. |
| Guard | `mitigate_forward` | Show the champion raising their guard to block an incoming hit. |
| Hit | `damage_forward` | Show the champion doubling over from a hit to the stomach. |
| Fallen | `dead_forward` | Show the fallen champion lying still on the ground. |

**Shared fixed prompt.** Copy this block after the action line.

```text
Use the champion in image 1. Keep the design, equipment, colors and pixel scale. Match the isometric view and keep the action at the same spot on the ground. Show one full-body pose on a solid #FF00FF background. Leave the top 30 percent of the canvas empty. Keep the same canvas size and character scale as the starting frame in image 1.
```

### Generate and review the frame

Use `generate_2d_asset` with `type=single_battle_frame`.

**Example generation.** This example uses the charge slot. Select `clip` from the table for the requested action.
Replace the angle-bracket values for the bound mod, preview name, approved starting frame, approved palette, and assembled prompt.

```json
{
  "action": "generate",
  "type": "single_battle_frame",
  "clip": "dash_forward",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<action_preview_name>",
  "firstFrame": "your_mods/<mod_directory_name>/.preview/<approved_starting_frame_png>",
  "palette": "your_mods/<mod_directory_name>/.preview/<palette_gpl>",
  "prompt": "<assembled_action_prompt>"
}
```

**Example check.** Use the same clip and palette. Replace `<finished_frame_path>` with the returned `path`.

```json
{
  "action": "check",
  "type": "single_battle_frame",
  "clip": "dash_forward",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<finished_frame_path>",
  "palette": "your_mods/<mod_directory_name>/.preview/<palette_gpl>"
}
```

**Example local processing.** If the player wants to reuse a full-resolution action PNG, use its path as `source`.
Use a fresh preview name. Reuse the approved starting frame and palette.

```json
{
  "action": "process",
  "type": "single_battle_frame",
  "clip": "dash_forward",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<new_action_preview_name>",
  "firstFrame": "your_mods/<mod_directory_name>/.preview/<approved_starting_frame_png>",
  "source": "<full_resolution_action_png>",
  "palette": "your_mods/<mod_directory_name>/.preview/<palette_gpl>"
}
```

1. Review `preview`. Compare the action's facing, scale, and placement with the approved starting frame.
2. After each successful check, render and open a card with the single-frame actions ready for review.
3. Show the current `raw`, `path`, and updated card in the same reply. Use full workspace-relative paths.
4. If the crop fails, show `raw` and wait for the player to confirm how to revise the pose.

**Example card command.** Pass one `--job` for each action ready for review. Put the latest action job last.
Replace the angle-bracket values with the bound mod directory, tool output directories, and champion name.
The card goes in the last job directory. Earlier cards stay with their own jobs.

```sh
node tools/art-card/render-battle-review.mjs \
  --job "your_mods/<mod_directory_name>/.preview/<earlier_action_job>" \
  --job "your_mods/<mod_directory_name>/.preview/<latest_action_job>" \
  --name "<champion_name>"
```

## Create the idle loop

Start after the player approves the full-resolution starting frame. Use this loop for `idle_forward`.
Use the same approved 1200 by 1020 PNG for `first_frame` and `last_frame`.
Request one four-second Seedance video at `480p` with `ratio=adaptive` and audio disabled.

### Build the idle prompt

**Optional subject.** Add only the player's extra requirements for the idle motion. Omit this part if the player gives none.

**Fixed idle prompt.** Copy this block after the optional subject.

```text
Animate exactly one gentle breathing cycle. Let the torso rise slightly, then settle back into the starting pose by the end. Keep both feet planted and the champion facing diagonally down-left. Keep the isometric camera fixed. Maintain the character design, size, pixel scale, and solid magenta background of the starting frame.
```

### Extract and review the idle frames

1. Keep the original MP4 in the bound mod's `.preview/` directory.
2. Decode the full video and count its frames. Let `N` be the count.
3. Take `round(i * (N - 1) / 8)` for each integer `i` from zero through seven.
4. Keep frame `N - 1` for the seam check. Exclude it from the exported loop.
5. Resize every frame to 1200 by 1020 with nearest-neighbor sampling. Key out magenta and check the top 180 rows.
6. Use the same crop for the entire loop. Remove the top 180 rows.
7. Use unfake and the approved palette to export eight transparent 80 by 56 PNGs.
8. Check the foot positions against the approved starting frame. Compare the last source frame with the first source frame.
9. Compare the eighth exported frame with the first. Show the MP4 and the looping GIF to the player.

Use 250 milliseconds per exported frame for a two-second loop. Use full workspace-relative paths in the reply.
If the crop would remove visible artwork, show the original MP4 and ask the player how to revise the motion.

## Design card feedback

Use `--lang en` for an English card or `--lang zh` for a Chinese card.
If you recommend a change, pass one `--suggestion "<suggested_change>"` per item in the player's language.
Open the card and check every suggestion in the yellow section. If you have no suggestions, omit `--suggestion`.
The player can comment on a suggestion in Mod Page Editor. Wait for the player to approve the specific change before making it.
