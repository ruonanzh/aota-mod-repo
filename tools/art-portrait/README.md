# Convert a champion portrait

Start from the concept image the player approved. Select the character view intended for the portrait.
Frame that view on a transparent canvas with the 172:212 aspect ratio. Keep the top of the head and the identifying features visible.
Save the fixed palette as one `#RRGGBB` colour per line. The same palette supplies the colours for the Grid artists.

Run from the workspace root. The output directory must exist. Use a new output filename.

```sh
node tools/art-portrait/convert.mjs <portrait-crop.png> <palette.txt> <portrait.png>
```

The converter maps the crop to the palette, reduces the image on a fixed grid and maps the colours again.
For a 172 × 212 px input, it only runs the palette step. The final image must contain visible pixels and transparent background pixels.
An input with a different aspect ratio needs a new crop. The converter reports an error before creating the output.
Review the result at native size and select the 48 × 48 px face crop from the finished portrait.

The workspace supplies [native tools](../../vendor/unfake/README.md) for Apple Silicon macOS and Windows x64.
Set `UNFAKE_BIN` when testing a different native build.


## Make the small champion icon

The symbol tool takes a 48 × 48 px face crop and a palette outline colour.
It runs unfake at scale 3 on a fixed grid, applies an alpha cutoff of 128 and draws a one-pixel outside outline.
Both 16 × 16 px symbols use the same outline colour and coverage rule.
The tool fills transparent neighbours of coloured pixels in all eight directions.
Where a coloured pixel touches the canvas edge, the tool paints that pixel with the outline colour.
Existing outline pixels do not seed another ring. Running the outline on the same result leaves it unchanged.

```sh
node tools/art-portrait/make-symbol.mjs <face.png> <palette.txt> "#RRGGBB" <symbol.png>
```

## Make the small Zodiac symbol

Start with its named 16 × 16 px Grid block. This command renders the block and applies the full outline.

```sh
node tools/art-portrait/make-symbol.mjs --zodiac <source.sprite> <block-name> <palette.txt> "#RRGGBB" <symbol.png>
```

Use an existing output directory and a new output name. Check both finished symbols at native size.
Every visible pixel touching transparency or the outside of the canvas must have the outline colour. Include diagonal neighbours in that check.
