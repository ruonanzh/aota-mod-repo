# Attack of the Astrals mod workspace

Create player mods only inside `your_mods/<mod_directory_name>/`. Treat other workspace files as reference material. Use the repository tools for runtime setup and game installation.

## Workspace map

- `your_mods/` holds player mod sources and previews.
- `reference/` holds working champion health changes and the Arena Warden example.
- [The documentation index](docs/INDEX.md) points to game facts and failure checks.
- `.pi/skills/` holds the setup, creation, installation, mod page, and player reply procedures.
- `.pi/extensions/` holds the agent tools.
- The lead agent uses `generate_2d_asset` for static artwork. See the [2D art skill](.pi/skills/2d-art/SKILL.md).
- `.pi/agents/` contains the existing art profiles for the battle artwork workflow.
- `scripts/` contains repository maintenance scripts. Skip this directory during mod sessions.
- `mod-repo.json` holds the game and runtime contract.

## Rules

1. Check resource paths and fields against game code, original resources, or observed results.
2. Run `validate_mod` after changing mod sources.
3. Validate before installing. Use `install_mod` with `action=uninstall` to remove a recorded game copy on the player's request.
4. Use the player's language and the game's localized names in player replies.

Use codemode for tool calls when it is available.
