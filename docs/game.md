# Game facts

## Tested build

The reference tests used Attack of the Astrals 1.0.9, Steam app `3991790`, build `27047438`, Godot 4.7, and GDPatch 0.2.4 on Apple Silicon.

## Installed game pack

The `inspect_game_code` tool reads the original pack from the recorded installation. It returns the engine version and a pack index fingerprint.
The reader was checked with Steam builds `27047438` and `27106769` on Apple Silicon.
The Steam build ID is available when the installation has a readable app manifest.
The reader resolves pack remaps in memory. Reconstructed GDScript retains line numbers. Comments and original spacing are unavailable.
Serialized resources contain stored field values and references. Scripts define field defaults.
Distributed mods cite game paths, functions, and builds. Game excerpts stay local.

## Runtime directories

| Platform | Loader | Active mods |
|---|---|---|
| macOS | `astrals_game.app/Contents/MacOS/GDPatch/libgdpatch_loader.dylib` | `astrals_game.app/Contents/MacOS/GDPatch/mods/` |
| Windows | `winmm.dll` beside `astrals_game.exe` | `GDPatch/mods/` |

Paths in the table start at the Steam game directory. `install_mod` installs into `mods/<mod_id>/`. Uninstalling removes the recorded game copy and preserves the workspace source.

On macOS, Steam uses `GDPatchLauncher.app` in the game directory. The launcher sets a per-process file limit of `16384` before starting the game. If Steam is closed, the installer can fill an empty launch option for the current account. It preserves existing custom options. The repository config records the loader versions and digests.

Windows uses normal Steam Play. The Windows path contract and bundled loader are present. Native Windows installation and gameplay are still pending.

## GDScript entry

Each reference has one `gdpatch_mod.toml` and an entry at `data/gdpatch/mods/<mod_id>/mod.gd`. The manifest `id` matches the entry directory. The scripts extend `Node`. The health examples apply their changes in `_ready()`. GDPatch can also load a compiled `mod.gdc` entry. The validator treats it as loose data. Compiled script loading still needs in-game verification.

## Champion resources

| Champion | Resource | Field checked |
|---|---|---|
| Gladiator | `res://content/champions/gladiator/gladiator_job.tres` | `base_max_health` |
| Butcher | `res://content/champions/butcher/butcher_job.tres` | `base_max_health` |

The Arena Warden reference duplicates the Gladiator job and uses the distinct ID `ARENA_WARDEN_JOB`. It registers the champion in the roster and uses the Gladiator configuration for in-game assets. It adds a fifth selection button to the Rogue column.

The English interface calls the playable unit a Champion, its battlefield action a Move, and the consumable a Scroll.
Arena Warden uses the Gladiator Move, Momentum Slam, as the basis for Shield Check.
Shield Check deals one extra damage to each displaced enemy.
The Scroll, Answer the Bell, uses the targeting rules from Guard.
It grants Revenge to the lowest-health Champion without Revenge. The game breaks ties randomly.
Arena Warden carries it as the signature Scroll and the first entry in its own Scroll pool.

On build `27047438`, `RootScene._ready()` rebuilds the Scroll registry before the main menu loads the saved run.
The example registers the Champion, Move, and Scroll when the root scene adds `GameController`.
The save records their IDs. The example uses the same IDs on the next launch.

## Localized mod text

Arena Warden supports English, Simplified Chinese (`zh`), and Traditional Chinese (`zh_TW`).
Arena Warden ships two gettext catalogs in `reference/arena_warden/data/gdpatch/mods/arena_warden/i18n/`.
The mod loads them into its own Godot translation domain. The English source strings supply the fallback.
`GameDataResource.tr_name()` returns the stored name when the resource has a `forced_id`.
Arena Warden sets the display text at registration and refreshes it on `PlayerPreferences.locale_changed`. Its save IDs stay fixed.
The Move reuses the game's translated Momentum Slam description and appends its extra damage rule.
The Scroll translation preserves the game's formatting tokens, including `{MODIFIER1}`. The game expands them when it draws the card.

## Measured behavior

- The unmodded team picker has 12 champions. Gladiator and Butcher each start at 9 HP.
- The health reference mods change Gladiator to 18 HP and Butcher to 12 HP. Installing them together preserves both changes. Removing one restores that champion's health on a fresh launch.
- Arena Warden adds a thirteenth champion. In the headless game, the fifth Rogue button selected Arena Warden, who entered battle at 16/16 HP.
- In the battle simulator, Shield Check dealt 2 damage to an enemy on the first tile and 2 to an ally on the second.
- Answer the Bell granted Revenge to the eligible Champion with the lowest health. Casting consumed the Scroll.
- A cold launch restored the new Move's usage count and the held Scroll from an Arena Warden 0.2.0 save.
- After upgrading a 0.1.0 save, the main menu restored the same run with Shield Check. The inventory retained Earthquake.
- A fresh game without Arena Warden restored the 12-champion roster.
- A Steam launch on macOS logged all three reference mods. The player confirmed the HP changes, Arena Warden selection and battle entry in the visible game.

On Apple Silicon, the patched loader created fresh saves with mode `0644`. In two isolated tests, Continue reopened the same battle after a full game restart. The two tests used zero mods and all three samples.
