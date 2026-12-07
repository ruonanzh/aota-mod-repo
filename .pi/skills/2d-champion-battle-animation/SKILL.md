---
name: 2d-champion-battle-animation
description: Create seven battle animation clips with two reference sheets, a shared champion palette, and one release register frame.
---

# Champion battle animation

Use this skill for a champion's battle sprites. Start with the approved champion concept and its GIMP palette. For a request about one clip, keep the other clips on the intended sprite.

## Fill in the examples

Use workspace-relative paths. Replace every value in angle brackets. The examples show how to assemble a prompt for this request.

| Placeholder | Value |
| --- | --- |
| `your_mods/<mod_directory_name>` | The bound mod directory |
| `<selected_template_id>` | The ID selected from the battle references |
| `<page_preview_name>` | A fresh preview name for this page |
| `<approved_concept_png>` | The workspace-relative path of the approved champion concept image |
| `<palette_gpl>` | The approved champion's GIMP Palette path |
| `<player_description>` | An optional English summary of the player's requested action or visual detail |
| `<chroma_key>` | The `suggestedChromaKey` returned by `action=refs` with the approved `palette` |
| `<release_frame_count>` | The number of release playback frames on the selected sheet |
| `<release_frame_number>` | The marked release frame, counted from 1 |
| `<idle_frame_count>`, `<cast_frame_count>` | The template's idle and cast playback frame counts |
| `<last_cast_cell>` | The last occupied cast cell on the Support sheet |
| `<assembly_preview_name>` | A fresh preview name for the assembled export |
| `<assembly_dir>` | The workspace-relative directory that contains the assembled files |
| `<release_page_png>`, `<support_page_png>` | The checked PNG paths returned for the two processed pages |
| `<release_preview_png>` | The playable release preview returned by assembly |
| `<design_card_path>` | The workspace-relative path to the finished design card |

## Prepare the static pose

### Choose the inputs

Use the approved champion concept and its GIMP Palette. Choose an original idle first frame with the same facing and a similar stance.

| Input | What to use |
| --- | --- |
| Image 1 | The selected original idle first frame |
| Image 2 | The approved champion concept at its original size |
| Subject | Optional requirements the player adds to the approved champion concept |
| Palette | The color values from the approved GIMP Palette |

Enlarge image 1 with nearest-neighbor sampling. Use the same canvas size for image 1 and the generated image. Use a supported integer multiple of the original frame size.

For Gladiator, enlarge the original 80 × 56 frame to 1200 × 840. Request a 1200 × 840 image.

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

**Palette and edge colors.** Append this block after the fixed prompt. Replace `<palette_colors>` with the hexadecimal colors from the approved GIMP Palette.

```text
Use only these colors: <palette_colors>. Use darker shades of each material's own color for thin, broken outlines. Reserve the darkest color for deep shadows and overlaps. Use a solid #FF00FF background.
```

### Check the pose and obtain approval

1. Remove the background color. Apply unfake with the same palette and the original frame size.
2. Check that every visible pixel uses a color from the approved palette. Check that the background is transparent.
3. Compare the pose with the original at the same scale. Check the body proportions, facing, equipment silhouette and foot placement.
4. Show the original reference and the processed pose to the player. Ask the player to approve a specific version.
5. Start the remaining animations after the player approves the static pose.

## Generate battle clips with Meshy sheets

### Choose the motion reference

Call `generate_2d_asset` with `type=battle` and `action=refs`. Open the template pages that match the player's champion and action. Use the attack style and motion to choose the template.

| Template | Template ID | Original role | Attack style | Motion to study | Idle, cast and release frames | Release register |
| --- | --- | --- | --- | --- | --- | --- |
| Gladiator | `gladiator_4x4` | Rogue | Close melee | Short forward swing with both feet close to the ground | 6, 4, 5 | Frame 2 |
| Hunter | `hunter_4x4` | Rogue | Physical ranged | Draw a bow, loose the shot and recover | 4, 6, 14 | Frame 2 |
| Sorcerer | `sorcerer_4x4` | Mage | Spellcasting | Extend the arm into a short lightning release | 6, 6, 12 | Frame 2 |
| Bastion | `bastion_4x4` | Knight | Shield melee | Brace behind the shield and drive it forward | 4, 4, 6 | Frame 2 |

The two-sheet template gives the action, frame count, cell locations, foot origin, facing and release register frame. Read the template values before building a prompt. The player may request a different release frame.

### Use two sheets

Use two 1536 × 1024 reference sheets. Each sheet has four rows and four columns of 384 × 256 cells.
The foot origin is at (192, 152) in each cell. Each game pixel is a 4 × 4 square in the reference.
Read the measured source size in the tool result. Use the processed preview to check the page at an enlarged scale.

| Sheet | Tool page | Cell numbers from 1 | Contents |
| --- | --- | --- | --- |
| Release | 0 | 1–14 | Release frames in playback order. Leave the unused cells empty. |
| Release | 0 | 15–16 | Empty. |
| Support | 1 | 1–6 | Idle frames 1–6. Leave the unused cells empty. |
| Support | 1 | 7–12 | Cast frames 1–6. Leave the unused cells empty. |
| Support | 1 | 13–16 | Dash, damage, mitigation and the fallen pose, in that order. |

A star marks the single release register frame. Use the template's marked frame by default. A cell marked `REUSE` refers to an earlier drawing. Reuse that drawing in the playback timeline.

### Supply all three images

| Meshy input | Tool parameter | Purpose |
| --- | --- | --- |
| Image 1 | `template` and `page` | Original action sheet for frame order, pose, pixel scale and facing |
| Image 2 | `palette` | The tool makes a swatch from the approved palette |
| Image 3 | `playerRef` | The approved champion concept for appearance and equipment |

Supply the approved concept and palette for every new generation. Use the same assets across both pages. Copy a player attachment into the bound mod's `.preview/` directory. Use the player's approved concept path.

### Build the prompt

**Optional subject.** Add the player's description in English when they give one. Keep it short. If they give no description, start with the fixed prompt.

Example subject only. Replace it with the player's request.

```text
The harbor knight drives his shield forward.
```

**Fixed prompt.** Copy this text. Replace the background key with the tool's value.

```text
Draw isometric pixel art. Match the pixel scale and shading of image 1. Use the palette in image 2. Use the champion design and equipment from image 3. Match the foot placement and head and shoulder direction in image 1. Omit grid lines, arrows and labels. Use <chroma_key> for the background.
```

**Release page.** Append this fixed block and replace the frame counts and register frame.

```text
Show the attack from preparation through recovery. Put release frames 1–<release_frame_count> in cells 1–<release_frame_count>. Show the release at frame <release_frame_number>. Follow the marked frame reuse. Leave unused cells empty.
```

**Support page.** Append this fixed block and replace the frame counts and last cast cell.

```text
Cells 1–<idle_frame_count>: idle loop at rest. Cells 7–<last_cast_cell>: cast frames 1–<cast_frame_count> for the targeting loop. Cells 13–16: movement, hit reaction, mitigation and a fallen pose. Leave unused cells empty.
```

Example Release call for a shield strike. Replace the example subject, template and frame values. Copy the fixed blocks with the values for the selected template.

```json
{
  "action": "generate",
  "type": "battle",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<page_preview_name>",
  "template": "<selected_template_id>",
  "page": 0,
  "palette": "<palette_gpl>",
  "playerRef": "<approved_concept_png>",
  "prompt": "The harbor knight drives his shield forward.\n\nDraw isometric pixel art. Match the pixel scale and shading of image 1. Use the palette in image 2. Use the champion design and equipment from image 3. Match the foot placement and head and shoulder direction in image 1. Omit grid lines, arrows and labels. Use #FF00FF for the background.\n\nShow the attack from preparation through recovery. Put release frames 1–6 in cells 1–6. Show the release at frame 2. Follow the marked frame reuse. Leave unused cells empty."
}
```

Example Support call without a player description. These frame counts are for the same shield template. Replace them with the selected template's values.

```json
{
  "action": "generate",
  "type": "battle",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<page_preview_name>",
  "template": "<selected_template_id>",
  "page": 1,
  "palette": "<palette_gpl>",
  "playerRef": "<approved_concept_png>",
  "prompt": "Draw isometric pixel art. Match the pixel scale and shading of image 1. Use the palette in image 2. Use the champion design and equipment from image 3. Match the foot placement and head and shoulder direction in image 1. Omit grid lines, arrows and labels. Use #FF00FF for the background.\n\nCells 1–4: idle loop at rest. Cells 7–10: cast frames 1–4 for the targeting loop. Cells 13–16: movement, hit reaction, mitigation and a fallen pose. Leave unused cells empty."
}
```

## Check the clips and bind the release frame

1. Compare the idle and release frames with the references. Align both comparisons at the same ground origin.
2. Check the palette, pose, feet, facing, empty cells and reused frames.
3. Assemble the processed pages and keep the template's frame order, weight, speed and loop settings.
4. Test the export at game speed. Check the release cue, both directions and the return to idle after cancellation.

The assembly records one zero-based `release_register_frame`. The loader applies it to the game sprite. The template supplies the default.

If the player chooses another frame, use that frame in the reference, prompt and game binding. Convert the player's frame number to a zero-based index. For the third frame, pass `"releaseRegisterFrame": 2`.
Use the override on the Release page's `action=generate` call. If you process an existing release PNG, use the same override on `action=process`. Use the selected override in `action=assemble`.
Review the release pose again if the player changes the cue after drawing.

Example assembly. Use the same template and the checked page paths.

```json
{
  "action": "assemble",
  "type": "battle",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<assembly_preview_name>",
  "template": "<selected_template_id>",
  "sources": ["<release_page_png>", "<support_page_png>"]
}
```

## Deliver the animation design card

1. Open `design-card.modpage.html` from the assembly's `.preview/` directory. Check that it uses the player's language.
2. Check the approved concept, palette, template pages and playable previews of the assembled clips.
3. Compare idle and release frames at the same scale. Mark the release register frame and show the release at game speed.
4. Put proposed visual changes in a yellow suggestions section. Use one entry for each change.
5. Send the release preview and design card link together. Use full workspace-relative paths.
6. Wait for the player to approve each proposed change before editing or generating another version.

To render the card with suggestions, run the command from the workspace root. Use `zh` or `en` for `<player_language>`. Pass `--suggestion` once per proposed change.

```sh
node tools/art-card/render-battle.mjs --job "<assembly_dir>" --name "<champion_name>" --lang "<player_language>" --suggestion "<suggested_change>"
```

Example chat delivery. Use the full paths for the current preview and card.

```md
![Release preview](<release_preview_png>)

[Open the animation design card](<design_card_path>)
```

Use the chat and page rules in [how-to-speak](../how-to-speak/SKILL.md) and [mod-page](../mod-page/SKILL.md).
