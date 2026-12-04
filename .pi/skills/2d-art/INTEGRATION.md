# Integrate AOTA artwork

## Package and bind a PNG

Keep working drawings and previews under `.preview/` in the bound mod directory.
For a mod that ships loose PNG files with GDPatch, the following layout worked in the isolated macOS test.

1. In the mod directory, save the finished PNG at `data/gdpatch/mods/<mod_id>/art/<name>.png`.
2. Read `res://gdpatch/mods/<mod_id>/art/<name>.png` with `FileAccess.get_file_as_bytes`.
3. Decode the PNG bytes with `Image.load_png_from_buffer`.
4. If decoding fails, correct the PNG or its path before continuing.
5. When decoding returns `OK`, create the texture with `ImageTexture.create_from_image`.
6. If the mod changes a shared resource for one owner, give that owner a separate copy.
7. Assign the texture to the field for the requested asset.

## Verify the integrated mod

Assemble the approved battle frames as Godot `SpriteFrames` using the artist’s timing and release cue.
For a projectile or impact, check the Move sequence and the intended front or rear layer.
Run `validate_mod` and the [isolated game test](../mod-creator/SKILL.md#test-the-mod-headlessly).
Check the changed button or sprite and an unaffected original. Test target selection, cancellation, movement, release and both facing directions.
If the preview and game differ, check the packaged path and texture binding.
