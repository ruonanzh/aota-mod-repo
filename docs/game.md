# Game facts

## Tested build

The reference tests used Attack of the Astrals 1.0.9, Steam app `3991790`, build `27047438`, Godot 4.7, and GDPatch 0.2.4 on Apple Silicon.

## Runtime directories

| Platform | Loader | Active mods |
|---|---|---|
| macOS | `astrals_game.app/Contents/MacOS/GDPatch/libgdpatch_loader.dylib` | `astrals_game.app/Contents/MacOS/GDPatch/mods/` |
| Windows | `winmm.dll` beside `astrals_game.exe` | `GDPatch/mods/` |

Paths in the table start at the Steam game directory. `install_mod` installs into `mods/<mod_id>/`. Uninstalling removes the recorded game copy and preserves the workspace source.

On macOS, Steam uses `GDPatchLauncher.app` in the game directory. The launcher sets a per-process file limit of `16384` before starting the game. If Steam is closed, the installer can fill an empty launch option for the current account. It preserves existing custom options. When it reports a manual step, use the launch option it prints. The repository config records the loader versions and digests.

Windows uses normal Steam Play. The Windows path contract and bundled loader are present. Native Windows installation and gameplay are still pending.

## GDScript entry

Each reference has one `gdpatch_mod.toml` and an entry at `data/gdpatch/mods/<mod_id>/mod.gd`. The manifest `id` matches the entry directory. The scripts extend `Node` and apply their changes in `_ready()`. GDPatch can also load a compiled `mod.gdc` entry. The validator treats it as loose data. Compiled script loading still needs in-game verification.

## Champion resources

| Champion | Resource | Field checked |
|---|---|---|
| Gladiator | `res://content/champions/gladiator/gladiator_job.tres` | `base_max_health` |
| Butcher | `res://content/champions/butcher/butcher_job.tres` | `base_max_health` |

The Arena Warden reference duplicates the Gladiator job and uses the distinct ID `ARENA_WARDEN_JOB`. It registers the champion in the roster and uses the Gladiator configuration for in-game assets. It adds a fifth selection button to the Rogue column.

## Measured behavior

- The unmodded team picker has 12 champions. Gladiator and Butcher each start at 9 HP.
- The health reference mods change Gladiator to 18 HP and Butcher to 12 HP. Installing them together preserves both changes. Removing one restores that champion's health on a fresh launch.
- Arena Warden adds a thirteenth champion. In the headless game, the fifth Rogue button selected Arena Warden, who entered battle at 16/16 HP.
- A fresh game without Arena Warden restored the 12-champion roster.
- A Steam launch on macOS logged all three reference mods. The player confirmed the HP changes, Arena Warden selection and battle entry in the visible game.

On Apple Silicon, the patched loader created fresh saves with mode `0644`. In two isolated tests, Continue reopened the same battle after a full game restart. The two tests used zero mods and all three samples.
