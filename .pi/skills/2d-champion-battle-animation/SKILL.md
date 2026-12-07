---
name: 2d-champion-battle-animation
description: Create a champion's static battle pose from the approved concept, an original idle reference, and the champion's GIMP palette.
---

# Champion battle animation

Use this skill for a champion's static battle pose. Start with the approved champion concept and its GIMP palette.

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
