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
