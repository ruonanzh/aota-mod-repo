# Attack of the Astrals mod workspace

Create Attack of the Astrals mods under `your_mods/`. This workspace uses GDPatch 0.2.4 and the `godot-gdscript` mod type.

- [AGENTS.md](AGENTS.md) gives workspace boundaries and a directory map.
- [Game documentation](docs/INDEX.md) covers the loader, measured behavior, and failure checks.
- `reference/gladiator_health/` and `reference/butcher_health/` change starting health independently.
- `reference/arena_warden/` adds a Rogue champion based on Gladiator.

## Mod form

The shipped GDScript examples use the following layout.

```text
gdpatch_mod.toml
data/gdpatch/mods/<mod_id>/mod.gd
```

## Agent tools

| Tool | Purpose |
|---|---|
| `try_set_game_dir` / `set_game_dir` / `check_game_paths` | Locate, record, and check the game paths |
| `check_runtime` | Check the GDPatch files, mod directories, and required launch configuration |
| `install_runtime` | Set up GDPatch for the recorded game |
| `inspect_game_code` | Find English game terms, search the installed pack, and read resource fields or script excerpts |
| `generate_2d_asset` | Generate, process, and check artwork and champion battle animations |
| `validate_mod` | Check the GDPatch mod files |
| `install_mod` | Install validated mod files or uninstall a recorded game copy |

Start with `setup-workspace`, then use `mod-creator` or `mod-installer` as appropriate. Use `mod-page` for design choices and summaries.

The three samples passed the team picker on Apple Silicon, Steam build `27047438`. The bundled macOS loader includes the AOTA save fix. Fresh runs resumed through Continue with zero mods and with all three samples enabled. See [failure checks](docs/traps.md) for older saves. Native Windows installation and gameplay still need acceptance.
