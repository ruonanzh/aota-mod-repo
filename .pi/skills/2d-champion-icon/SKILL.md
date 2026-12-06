---
name: 2d-champion-icon
description: Reuse, create or check a champion Move icon for Attack of the Astrals.
---

# Champion icons

## Champion Move icon

Use the existing game icon when testing gameplay. Generate a new icon when the player requests new art. Start from the approved champion concept and its palette. Make one icon at a time unless the player requests several specific icons together.

### Select the references

Call `generate_2d_asset` with `action=refs` and `type=champion_move`. Choose an original Move that shows a similar action at icon size.

| Meshy input | Tool parameter | Purpose |
| --- | --- | --- |
| Image 1 | `reference` | The selected original Move ID. Match its framing, pixel scale and shading. |
| Image 2 | `palette` | The approved champion's `palette.gpl`. The tool builds a color swatch from it. |
| Image 3 | `playerRef` | The approved concept image in the bound mod directory. Use its champion and equipment. |

### Build the prompt

Write one or two English sentences naming the Move and what the champion does. Include the equipment needed to read the action. Add a light effect to the subject only if the player explicitly requests it. Append the fixed text below verbatim.

```text
Match the framing, pixel scale and shading of image 1. Use only the colors in image 2. Paint the champion’s solid forms with opaque colors, including their shadows.
```

Example only. Replace this subject with the player’s champion and action.

```text
Draw a game pixel-art icon for Force of Will. Show the champion from image 3 raising his lighthouse shield with resolve.
```

The tool sends `aspect_ratio: "1:1"` and `background: "opaque"`. The finished Move icon uses a transparent 48 × 48 canvas.

### Generate and check one Move

Replace angle-bracket placeholders with workspace-relative paths or a fresh preview name. Example call. Replace the subject and reference ID. Copy the fixed prompt text as written.

```json
{
  "action": "generate",
  "type": "champion_move",
  "modDir": "your_mods/<mod_directory_name>",
  "name": "<move_preview_name>",
  "reference": "SKILL_BASTION_SKILL",
  "palette": "<palette_gpl>",
  "playerRef": "<approved_concept_image>",
  "prompt": "Draw a game pixel-art icon for Force of Will. Show the champion from image 3 raising his lighthouse shield with resolve.\n\nMatch the framing, pixel scale and shading of image 1. Use only the colors in image 2. Paint the champion’s solid forms with opaque colors, including their shadows."
}
```

Inspect the raw PNG and the finished icon on light and dark backgrounds. At native size, check that the champion, action and signature equipment remain readable. Check solid surfaces and shadows for unintended transparency. If Meshy adds an unrequested glow, halo or light trail, flag it for revision. Treat a failed visual check as pending even when the tool check passes.

```json
{
  "action": "check",
  "type": "champion_move",
  "modDir": "your_mods/<mod_directory_name>",
  "source": "<finished_move_png>",
  "palette": "<palette_gpl>"
}
```

### Deliver the design card

Show the raw Meshy image, finished icon and original Move side by side. Include nearest-neighbor enlargements and native-size views of both icons. Label the card with the in-game Move name, its gameplay effect and the champion's palette. Deliver the finished PNG with the card.
