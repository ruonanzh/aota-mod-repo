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
| Champion palette | `palette.txt` | One `#RRGGBB` value per line |

See the [champion art measurements](../../../docs/champions.md#portraits-and-icons) and [original samples](../../../reference/art-samples/README.md).

## Fill in the examples

Replace every value in angle brackets before calling a tool. Use workspace-relative paths for files in the bound mod directory.

| Placeholder | Value |
| --- | --- |
| `your_mods/<mod_directory_name>` | The bound mod directory |
| `<player_reference_png>` | The path to the player's reference PNG |
| `<approved_concept_png>` | The path returned for the approved concept, or the path to the approved player PNG |
| `<concept_preview_name>`, `<portrait_preview_name>`, `<face_preview_name>`, `<symbol_preview_name>` | A new preview name for each output |
| `<original_portrait_id>`, `<reference_canvas>`, `<pixel_block_size>` | The ID, canvas dimensions and block size reported by `action=refs` |
| `<portrait_png>`, `<face_icon_png>` | The PNG paths returned by the portrait and face calls |

Replace the example subject text with the player's subject. Copy the fixed concept prompt text as written.

## Establish the concept

If the player supplies an approved concept, use it as the concept. For a new concept, use the player's description, reference image, or both. Record the champion's silhouette, face, clothing, equipment and two features that must survive at icon size.

Call `generate_2d_asset` with `action=generate` and `type=concept`. When the player supplies a reference PNG, pass it as `playerRef`. Show the full-size concept PNG for approval. Use the approved concept as the reference for the in-game portrait.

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

## Set the champion palette

1. If the player supplies a palette, use it.
2. Otherwise, choose colors from the approved concept. Give each color a role in the design.
3. Record the palette in `.preview/palette.txt` with one `#RRGGBB` value per line.
4. Use that palette for the portrait and both icons. Reserve `#000000` for the symbol's required outer stroke.

For the tailor example, navy carries the coat, ivory identifies the mask, silver separates the shears, brass marks the spool, and teal accents the thread. This example palette is for the tailor. Record the chosen champion palette in the file used by the calls below.

```text
#0F141C
#2A3142
#3D4A63
#8A97A8
#D8E3EA
#E9E2D6
#C9A26B
#7FD6C8
```

## Generate the in-game portrait

1. Call `generate_2d_asset` with `action=refs` and `type=champion_portrait` to choose a comparable original portrait.
2. Use the chosen original for framing, pixel grain and light and shadow clusters.
3. Call `action=generate` with the approved concept as `playerRef` and the champion palette as `palette`.
4. If the player supplies an approved portrait, use `action=check` or `action=process` on that PNG.
5. Inspect the 172 × 212 portrait at native size. Keep the face clear, the background transparent and the silhouette reaching the bottom edge.

Build the English portrait prompt from these parts.

| Part | What to write |
| --- | --- |
| Champion | State the player's design and the features that must remain recognizable. If the player supplied an image, name the features it supplies. |
| Reference roles | With all three inputs, image 1 is the original portrait, image 2 is the palette swatch and image 3 is the approved concept. |
| Composition | State the view, crop, background and space for the face. Use the canvas and block size from `refs` for the selected original. |

The same prompt structure applies to a generated concept and a player-supplied concept. Use the approved concept PNG path returned by the tool or recorded for the player image. If the player requests a different style, describe it explicitly. When you omit the original reference, the palette becomes image 1 and the concept becomes image 2.

**Worked portrait example using a player-supplied concept.** The player approves their tailor image as the concept and requests the original game's pixel-art style. The Bastion reference uses a 1152 × 1536 canvas and 6 × 6 pixel blocks.

```json
{
  "action": "generate",
  "type": "champion_portrait",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<portrait_preview_name>",
  "reference": "<original_portrait_id>",
  "playerRef": "<approved_concept_png>",
  "palette": "your_mods/<mod_directory_name>/.preview/palette.txt",
  "chromaKey": "#FF00FF",
  "prompt": "Draw the masked tailor from image 3 for Attack of the Astrals. Keep the ivory half-mask and silver shears. Match the game pixel grain and framing in image 1. Use only the colors in image 2. Use the <reference_canvas> canvas with flat <pixel_block_size> pixel blocks. Face screen right in three-quarter view. Keep the head clear and bring the coat to the bottom of the portrait area. Use #FF00FF for the empty background."
}
```

If the portrait needs reframing, run `action=process` on the saved raw PNG with a new name. For a recorded Meshy task, resume with its task ID and the same preview name.

## Derive both icons

1. Open the finished portrait and choose the 48 × 48 face crop. Keep the champion's primary face feature in the crop.
2. Record its top-left pixel. Call `generate_2d_asset` with `action=process` and `type=champion_face`.
3. Pass the finished portrait as `source` and `[x, y, 48, 48]` as `crop`.
4. Use the finished face icon as `source` for `action=process` and `type=champion_symbol`.
5. Use the same palette. The tool reduces the face 3:1 with unfake and adds a 1-pixel pure black outline.
6. Inspect both icons at native size. If a feature disappears, choose a new face crop and process both icons again.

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
  "palette": "your_mods/<mod_directory_name>/.preview/palette.txt"
}
```

```json
{
  "action": "process",
  "type": "champion_symbol",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<symbol_preview_name>",
  "source": "<face_icon_png>",
  "palette": "your_mods/<mod_directory_name>/.preview/palette.txt"
}
```

## Deliver and check

Show the player the approved concept, portrait, face icon and symbol. Deliver the four PNGs and the shared `palette.txt`. Compare the three game textures with original samples at native size.

Check the 16 × 16 symbol on light and dark backgrounds. Check that its 1-pixel outline includes diagonal edges. If the player requested mod integration, bind the three game textures to the listed slots and follow the [PNG integration and game checks](../2d-art/SKILL.md#integrate-aota-artwork).
