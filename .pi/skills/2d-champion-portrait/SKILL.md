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

## Establish the concept

Use the player's description, image, or both. Record the champion's silhouette, face, clothing, equipment and two features that must survive at icon size.

1. If the player supplies an approved concept, use it as the concept.
2. For a new concept, call `generate_2d_asset` with `action=generate`, `type=concept` and a short English prompt.
3. If the player supplies a guide PNG, pass it as `identity`. State which features to keep and which to change.
4. Show the returned full-size concept PNG for approval before generating the in-game portrait.

Build the concept prompt from the champion brief and the requested presentation. When using a guide image, call it image 1. Use the approved concept's own PNG as the identity reference for the in-game portrait.

Use a three-quarter view facing screen right by default. If the approved concept faces left, use a mirrored working copy for the static portrait set.

**Description example.** The player asks for a masked tailor with a dark coat, silver shears and teal thread. Use this `generate_2d_asset` call.

```json
{
  "action": "generate",
  "type": "concept",
  "modDir": "your_mods/silhouette_tailor",
  "name": "tailor",
  "prompt": "Design one champion for Attack of the Astrals: a short-haired tailor with an ivory half-mask, a midnight coat, a brass spool, silver shears and one teal thread. Show a three-quarter view facing screen right. Keep the mask and shears easy to recognize. Use a plain background and show the whole champion."
}
```

**Guide image example.** The player's image shows a short-haired tailor in a high-collared coat and an ivory half-mask. The player asks to add silver shears. Pass the guide PNG and state the requested change.

```json
{
  "action": "generate",
  "type": "concept",
  "modDir": "your_mods/silhouette_tailor",
  "name": "tailor-from-guide",
  "identity": "your_mods/silhouette_tailor/.preview/coat-and-mask.png",
  "prompt": "Design one champion for Attack of the Astrals. Keep the short dark hair, ivory half-mask and high-collared midnight coat in image 1. Add silver shears and one teal thread. Show the whole champion in three-quarter view facing screen right against a plain background."
}
```

## Set the champion palette

1. If the player supplies a palette, use it.
2. Otherwise, choose colors from the approved concept. Give each color a role in the design.
3. Record the palette in `.preview/palette.txt` with one `#RRGGBB` value per line.
4. Use that palette for the portrait and both icons. Reserve `#000000` for the symbol's required outer stroke.

For the tailor example, navy carries the coat, ivory identifies the mask, silver separates the shears, brass marks the spool, and teal accents the thread. Use the values in the portrait example below.

## Generate the in-game portrait

1. Call `generate_2d_asset` with `action=refs` and `type=champion_portrait` to choose a comparable original portrait.
2. Use the chosen original for framing, pixel grain and light and shadow clusters.
3. Call `action=generate` with the approved concept as `identity` and the champion palette as `palette`.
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
  "modDir": "your_mods/silhouette_tailor",
  "name": "portrait",
  "reference": "BASTION_JOB",
  "identity": "your_mods/silhouette_tailor/.preview/concept.png",
  "palette": ["#0F141C", "#2A3142", "#3D4A63", "#8A97A8", "#D8E3EA", "#E9E2D6", "#C9A26B", "#7FD6C8"],
  "chromaKey": "#FF00FF",
  "prompt": "Draw the masked tailor from image 3 for Attack of the Astrals. Keep the ivory half-mask and silver shears. Match the game pixel grain and framing in image 1. Use only the colors in image 2. Use the 1152x1536 canvas with flat 6x6 pixel blocks. Face screen right in three-quarter view. Keep the head clear and bring the coat to the bottom of the portrait area. Use #FF00FF for the empty background."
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
  "modDir": "your_mods/silhouette_tailor",
  "name": "face",
  "source": "your_mods/silhouette_tailor/.preview/static-art-portrait/asset.png",
  "crop": [42, 43, 48, 48],
  "palette": "your_mods/silhouette_tailor/.preview/palette.txt"
}
```

```json
{
  "action": "process",
  "type": "champion_symbol",
  "modDir": "your_mods/silhouette_tailor",
  "name": "symbol",
  "source": "your_mods/silhouette_tailor/.preview/static-art-face/asset.png",
  "palette": "your_mods/silhouette_tailor/.preview/palette.txt"
}
```

## Deliver and check

Show the player the approved concept, portrait, face icon and symbol. Deliver the four PNGs and the shared `palette.txt`. Compare the three game textures with original samples at native size.

Check the 16 × 16 symbol on light and dark backgrounds. Check that its 1-pixel outline includes diagonal edges. If the player requested mod integration, bind the three game textures to the listed slots and follow the [PNG integration and game checks](../2d-art/SKILL.md#integrate-aota-artwork).
