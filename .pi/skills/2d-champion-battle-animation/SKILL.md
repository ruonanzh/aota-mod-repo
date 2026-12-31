---
name: 2d-champion-battle-animation
description: Read the mod-creator skill before opening this skill. Create a champion's static battle pose, eight-frame idle, release, and cast clips, and single-frame charge, guard, hit, and fallen poses.
---

# Champion battle animation

Read [mod-creator](../mod-creator/SKILL.md) first.

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

Use this skill when the player wants a static battle pose, an idle, release, or cast clip, or a single-frame action for their champion.

## Prepare the static pose

### Choose the inputs

| Input | What to use |
| --- | --- |
| Image 1 | The tool automatically supplies the first Bastion idle frame at 15x nearest-neighbor scale on the 1200 by 1020 canvas. |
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
5. Ask the player to approve the 1200 by 1020 PNG returned in `raw` by `type=static_pose`.
6. Record that exact workspace-relative path as the **approved starting frame** for this champion.

The same `static_pose` result gives the 80 by 68 game-size pose in `path` and the comparison image in `preview`.
If the player supplies the approved starting frame as an attachment, copy the original PNG into the bound mod's `.preview/` directory.
Use the workspace-relative path of that copy.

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

Pass the approved starting frame as `firstFrame`. The tool sends it as the only image reference.
Pass the approved champion palette. The tool automatically adds up to four colors from each action.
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
Replace `<approved_static_pose_raw_path>` with the complete recorded path to the approved starting frame.
Use the bound mod directory, a fresh preview name, the approved palette, and the assembled prompt for the other placeholders.

```json
{
  "action": "generate",
  "type": "single_battle_frame",
  "clip": "dash_forward",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<action_preview_name>",
  "firstFrame": "<approved_static_pose_raw_path>",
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
  "firstFrame": "<approved_static_pose_raw_path>",
  "source": "<full_resolution_action_png>",
  "palette": "your_mods/<mod_directory_name>/.preview/<palette_gpl>"
}
```

1. Review `preview`. Compare the action's facing, scale, and placement with the approved starting frame.
2. After each successful check, render and open a card with the single-frame actions ready for review.
3. Show the current `raw`, `path`, and updated card in the same reply. Use full workspace-relative paths.
4. If artwork touches the canvas edge, show `raw` and ask the player to review the affected detail.

**Example card command.** Pass one `--job` for each action ready for review. Put the latest action job last.
Replace the angle-bracket values with the bound mod directory, tool output directories, and champion name.
The card goes in the last job directory. Earlier cards stay with their own jobs.

```sh
node tools/art-card/render-battle-review.mjs \
  --job "your_mods/<mod_directory_name>/.preview/<earlier_action_job>" \
  --job "your_mods/<mod_directory_name>/.preview/<latest_action_job>" \
  --name "<champion_name>"
```

## Create eight-frame idle, release, and cast clips

Generate one video per clip. Use `idle_forward` for idle, `release_forward` for the Move release, and `cast_forward` for preparation.
Supply the approved starting frame for both Seedance image roles, `first_frame` and `last_frame`.
Request one four-second Seedance video at `480p` with `ratio=adaptive` and audio disabled.

### Use the player's motion requests

For all three clips, the player's extra motion requirements are optional. If the player only names the action, use its default below.
Include each requested motion detail in the English prompt sent to Seedance. Replace any conflicting default motion instruction.
For a revision requested in chat or in Mod Page Editor, start with the prompt used for that clip.
Apply the player's requested changes and keep the other agreed motion details. Use the same approved starting frame for both image roles.

### Build the idle prompt

**Default idle prompt.** Copy this block when the player gives no extra requirements.
For a custom idle, edit the motion description. Keep the facing, camera, character design, pixel scale, and background instructions.

```text
Animate exactly one gentle breathing cycle. Let the torso rise slightly, then settle back into the starting pose by the end. Keep both feet planted and the champion facing diagonally down-left. Keep the isometric camera fixed. Maintain the character design, size, pixel scale, and solid magenta background of the starting frame.
```

### Build a release or cast prompt

Build the subject from the champion, Move, and equipment. Include the player's requested motion details in that subject.
For `release_forward`, describe one attack, its release cue, and the return to the starting stance.
For `cast_forward`, describe the preparation, a brief hold, and the return to the starting stance.

**Example release subject only.** Replace the shield bash with the requested attack.

```text
Animate one shield bash. Draw the shield back, thrust it diagonally down-left once at the midpoint, then return to the starting stance. Hold the forward pose briefly.
```

**Example cast subject only.** Replace the shield preparation with the requested motion.

```text
Animate one preparation cycle. Draw the shield close and lower the body into a braced stance. Hold briefly, then return to the starting stance. Keep both feet planted.
```

**Fixed release and cast prompt.** Append this block to the selected subject.

```text
Keep the champion facing diagonally down-left and the isometric camera fixed. Match the starting frame’s character design, size, pixel scale, and solid magenta background.
```

**Fixed cast-only instruction.** Append this sentence to every `cast_forward` prompt.

```text
Do not show any projectiles.
```

### Examples of player requests and final prompts

These are examples. Use the current player's words and the approved champion design to write the motion.
Each example shows the player request first and the complete Seedance prompt second.

**Idle request.**

```text
For idle, keep the body still and let the cloak sway gently once.
```

```text
Keep the torso still. Let the cloak sway once and settle back into its starting position. Keep both feet planted and the champion facing diagonally down-left. Keep the isometric camera fixed. Maintain the character design, size, pixel scale, and solid magenta background of the starting frame.
```

**Release revision.**

```text
Raise the shield a little higher before the bash. Keep it to one hit.
```

```text
Raise the shield higher before the strike. At the midpoint, bash once diagonally down-left. Hold briefly, then return to the starting stance. Keep the champion facing diagonally down-left and the isometric camera fixed. Match the starting frame’s character design, size, pixel scale, and solid magenta background.
```

**Cast request.**

```text
Have the star painter unfold her star chart, hold it open for a moment, then fold it again.
```

```text
Unfold the star chart, hold it open briefly, then fold it and return to the starting stance. Keep the champion facing diagonally down-left and the isometric camera fixed. Match the starting frame’s character design, size, pixel scale, and solid magenta background. Do not show any projectiles.
```

### Generate or process the clip

Use `generate_2d_asset` with `type=battle_video`. Supply the assembled English prompt and the approved starting frame.

**Example generation.** Select the requested clip and replace the placeholders with the bound mod, preview name, starting frame, palette, and prompt.

```json
{
  "action": "generate",
  "type": "battle_video",
  "clip": "idle_forward",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<clip_preview_name>",
  "firstFrame": "<approved_static_pose_raw_path>",
  "palette": "<approved_palette_path>",
  "prompt": "<assembled_clip_prompt>"
}
```

To process an existing MP4 locally, use `action=process` with its workspace-relative `source` path and omit `prompt`.
To resume a submitted task, use `action=check` with the original mod directory, clip and preview name.

### Extract and review the eight frames

1. Keep the original MP4 in the bound mod's `.preview/` directory.
2. Decode the full video and count its frames. Let `N` be the count.
3. Take `round(i * (N - 1) / 8)` for each integer `i` from zero through seven.
4. Reserve source frame `N - 1` for comparison with source frame zero. Export only the eight calculated indices.
5. Normalize the entire source canvas to 1200 by 1020 with nearest-neighbor sampling.
6. Key out magenta. Keep the same ground origin, scale and placement throughout the clip.
7. The tool adds up to four colors from the clip to the approved palette. All eight frames share this palette. Unfake exports eight transparent 80 by 68 PNGs.
8. Check the foot positions against the approved starting frame. Compare the last source frame with the first source frame.
9. For idle and cast, compare the eighth exported frame with the first at the loop boundary.
10. For release, identify one exported frame showing the Move's release cue. Record its zero-based index as `release_register_frame`.
11. For release, honor a player override. Report the display frame number and its zero-based index.
12. Show the MP4, animated preview and design card together using their full workspace-relative paths.

Idle and cast loop in game. Release plays once. A release preview can repeat for inspection.
In the [Lampkeeper shield-bash test](../../../docs/champions.md#animation-for-a-new-champion), the impact first appears on display frame 5, index 4. Choose the cue from each champion's exported action.

Use 8 FPS for the design card, chat GIF, and game playback. Each eight-frame clip plays for one second. Use full workspace-relative paths in the reply.
If artwork meets the source video boundary, review the original before suggesting a change.

**Example clip card.** Use the completed video job directory, the champion name, and any player-facing suggestions.

```sh
node tools/art-card/render-battle-clip.mjs --job "your_mods/<mod_directory_name>/.preview/<video_job>" --name "<champion_name>"
```

## Bind the complete battle sprite

Use the player's approved version of each clip.
When the player revises an action, reuse the other approved clips.
Each frame uses an 80 by 68 canvas. The ground origin is `(38, 50)` and the sprite offset is `(2, -16)`.

**Example assembly.** Replace each job placeholder with its workspace-relative preview directory. Use the reviewed release index or the player's override.

```sh
node tools/battle-assemble/run.mjs --mod-dir "your_mods/<mod_directory_name>" --template "<native_template_id>" \
  --idle "<idle_job>" --cast "<cast_job>" --release "<release_job>" --dash "<dash_job>" \
  --damage "<damage_job>" --mitigate "<mitigate_job>" --dead "<dead_job>" \
  --out "<assembly_name>" --release-register-frame <reviewed_index>
```

Copy `battle-atlas.png`, `battle-animations.json` and `battle-loader.gd` together under `data/gdpatch/mods/<mod_id>/art/battle/`.
Load the packaged loader and call `build_prefab(asset_dir)` with `res://gdpatch/mods/<mod_id>/art/battle/` as `asset_dir`.
Assign the returned scene to the custom job's `sprite_prefab` before registration. See [Arena Warden](../../../reference/arena_warden/data/gdpatch/mods/arena_warden/mod.gd) for the registration hook.
Check left and right facing, animation transitions, and the release cue in game.

### Replace one action

The [assembly command](../../../tools/battle-assemble/run.mjs) requires seven clips. For one replacement, inspect the target champion's sprite scene and the [loader implementation](../../lib/battle-export.ts).
Use a champion-specific copy of `SpriteFrames`. Replace the requested clip and align its frames to the existing sprite's ground origin.
Check the transition to an unchanged clip in both facing directions. See [Battle sprites](../../../docs/champions.md#battle-sprites) for native sizes, offsets, and mirroring.

## Design card feedback

Use `--lang en` for an English card or `--lang zh` for a Chinese card.
If you recommend a change, pass one `--suggestion "<suggested_change>"` per item in the player's language.
Open the card and check every suggestion in the yellow section. If you have no suggestions, omit `--suggestion`.
The player can comment on a suggestion in Mod Page Editor. Wait for the player to approve the specific change before making it.
