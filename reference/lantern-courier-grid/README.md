# Lantern Courier

This sample contains original Grid artwork for a champion and a Zodiac named Guiding Moth.
Three artists shared the moth mask, teal cloak and amber lantern design. They drew the portraits, icons and battle poses in separate character grids.

![Lantern Courier portraits and icons](overview.png)

The [battle preview](battle-preview.gif) shows the idle, cast and release clips in sequence.
The [release preview](release-preview.apng) shows one release at its original timing.

## Editable sources

| Source | Output |
| --- | --- |
| [Champion portrait grid](portrait.sprite) | A 172 × 212 px portrait and a 48 × 48 px face. The face crop starts at pixel (55, 48). |
| [Zodiac portrait grid](zodiac.sprite) | The 100 × 128 px Guiding Moth portrait. |
| [Icon grids](icons.sprite) | The champion symbol, base Move, Upgrade, Scroll, Zodiac symbol and Zodiac Move. |
| [Battle grids](lantern-courier.sprite) | 26 distinct 96 × 64 px frames. |
| [Battle layout](lantern-courier-spriteframes.json) | Seven clips with 28 frame entries. Each entry specifies its grid block, crop and duration. |

Hunter supplies the frame dimensions and playback timing. The release clip lasts 1.10 seconds.
The release signal uses index 4, where the outward light appears at 200 ms.
The [runtime sheet](lantern-courier-sheet.png) contains the frames on a transparent background.

## Rebuild the art

Run these commands from the workspace root. They write to the current directory.

```sh
node tools/art-grid/render.mjs reference/lantern-courier-grid/icons.sprite scroll scroll.png
node tools/art-grid/render.mjs reference/lantern-courier-grid/portrait.sprite portrait portrait.png
node tools/art-grid/render.mjs reference/lantern-courier-grid/lantern-courier.sprite --atlas reference/lantern-courier-grid/lantern-courier-spriteframes.json lantern-courier-sheet.png
```

Use a different block name to render another image from the same source. One character in a grid represents one pixel.
The renderer uses the palette declared above each block. The period represents a fully transparent pixel.
The original grid parser and renderer come from `probably-stolen-mod-repo`, commit `54bf2b5`.
