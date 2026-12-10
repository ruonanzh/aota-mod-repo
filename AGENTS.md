# Attack of the Astrals mod workspace

Create player mods only inside `your_mods/<mod_directory_name>/`. Treat other workspace files as reference material. Use the repository tools for runtime setup and game installation.

## Workspace map

- `your_mods/` holds player mod sources and previews.
- `reference/` holds sample mods, original artwork, champion portrait style references, and animation templates.
- [The documentation index](docs/INDEX.md) points to game facts and failure checks.
- `.pi/skills/` holds the setup, creation, installation, mod page, and player reply procedures.
- `.pi/extensions/` holds the agent tools.
- The lead agent uses `generate_2d_asset` for static artwork and champion battle animations. See the [2D art skill](.pi/skills/2d-art/SKILL.md). To diagnose an MP4 input error, run the bundled `ffprobe` by its workspace path.
- `tools/` contains game inspection, headless testing, and art utilities.
- `vendor/ffmpeg/` contains FFmpeg and ffprobe for macOS arm64 and Windows x64. See the [FFmpeg README](vendor/ffmpeg/README.md).
- `editors/` contains the Mod Page Editor.
- `scripts/` contains maintainer scripts and Simplified Chinese reference guides. During mod sessions, only read linked `scripts/*.zh-CN.md` guides from this directory.
- `mod-repo.json` holds the game and runtime contract.

## Rules

1. Check resource paths and fields against game code, original resources, or observed results.
2. Run `validate_mod` after changing mod sources.
3. Validate before installing. Use `install_mod` with `action=uninstall` to remove a recorded game copy on the player's request.
4. Use the player's language and the game's localized names in player replies.

Use codemode for tool calls when it is available.
