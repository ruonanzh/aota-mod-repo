# Test a mod in an isolated game

Run from the AOTA workspace root with Node.js 22.19 or later. Record the game directory and validate the mod sources first.

| Platform | Test conditions |
|---|---|
| Apple Silicon macOS | The runner uses the bundled native libraries. Headless tests need no Xcode Command Line Tools. |
| Windows | Exit Steam before testing. The runner checks for the client before each launch. Native acceptance is pending. |

The product data root defaults to `~/.gamer-agent-pi`. The runner honors `PI_DESKTOP_DATA_DIR` in isolated app sessions.
Each invocation creates `tmp/headless/aota-mod-repo/run-*/` under that root.
The `game/` directory holds the copied executable, the bundled GDPatch loader, the workspace mod, and any named dependencies.
The `profile/` directory holds test saves. Every cold process reuses that profile. The runner deletes its run directory after the test.
Probe, engine, and GDPatch logs remain in the mod directory under `.preview/headless-runs/`.

The copy disables automatic Steam initialization and uses an offline Steam autoload for this test.
On Windows, the runner starts the copied `astrals_game.exe` with an isolated `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, and temporary directory.
The probe starts after Godot confirms the test data path and offline Steam flags. These settings isolate normal game saves.
The Windows process retains the user's filesystem and network permissions.

On macOS, the runner checks both native library hashes before launch.
The libraries check the test profile, block network access, and log native crashes.
If a library is missing or its hash differs, update the AOTA workspace and run the test again.

## One process

```sh
node tools/headless-test/run.mjs --mod-dir your_mods/my_mod --probe your_mods/my_mod/.preview/check.gd
```

Each probe extends `Node`. For example, this check tests the installed game resource used by the Gladiator Health example.

```gdscript
extends Node

func _ready() -> void:
    get_tree().process_frame.connect(check_health, CONNECT_ONE_SHOT)

func check_health() -> void:
    var gladiator = load("res://content/champions/gladiator/gladiator_job.tres")
    printerr("OBS Gladiator HP=", gladiator.base_max_health)
    if gladiator.base_max_health != 18:
        printerr("CHECK FAIL expected Gladiator HP 18")
        get_tree().quit(1)
        return
    printerr("CHECK PASS")
    get_tree().quit()
```

For a gameplay change, also exercise the relevant picker, battle, reward, or inventory action. Test an unaffected case.

For a complete team picker and battle example, see the [Arena Warden probe](../../reference/headless/picker_check.gd).
It uses the [Arena Warden reference mod](../../reference/arena_warden/).
For another mod, adapt the relevant functions and assertions in its own `.preview/` directory.

## Probe output

1. Print observations with `printerr("OBS ", value)`.
2. If a check fails, print `printerr("CHECK FAIL ", reason)` and exit with `get_tree().quit(1)`.
3. After all checks pass, print `printerr("CHECK PASS")` on a separate line.
4. Keep that line free of additional text. Exit with `get_tree().quit(0)`.

Example output:

```text
OBS Gladiator HP=18
OBS Butcher HP=9
CHECK PASS
```

A missing completion marker, game error, timeout, crash, or failed assertion fails the run.
The runner retains recognized offline, fresh-profile, and engine teardown diagnostics in the log.

## Cold restart

```sh
node tools/headless-test/run.mjs --mod-dir your_mods/warden_ironwall_training \
  --with-mod arena_warden \
  --probe your_mods/warden_ironwall_training/.preview/claim.gd \
  --cold-probe your_mods/warden_ironwall_training/.preview/restore.gd --cold-runs 4
```

The initial probe earns the upgrade through the game's reward path and saves the run.
The restart probe inspects the automatically restored run before resetting any state.
Both print `printerr("CHECK RUN ", Player.run_state.run_id)` and the final `CHECK PASS`.
The runner compares the run IDs across processes. The probe checks the actual effect, such as maximum health.
For a shared probe, read `OS.get_environment("AOTA_TEST_PHASE")`. The values are `initial` and `cold`.
Use `--with-mod <mod_id>` once for each required active dependency.
The runner identifies installed dependencies by their GDPatch manifest IDs.
The installation directory name can differ from the mod ID.

## Rebuild the macOS libraries

Maintainers need Node.js 22.19 or later and Xcode Command Line Tools to rebuild these files on Apple Silicon.

```sh
node tools/headless-test/build-macos-helpers.mjs
```

The build writes both libraries and their checksums under `vendor/headless/macos-arm64/`.
Before release, run a probe and a cold restart on an Apple Silicon Mac without Xcode Command Line Tools.

## Native Windows acceptance

1. Record the game path from a native x64 Windows Steam installation. Keep the benchmark mod and probe in the workspace.
2. Start with Steam running. The runner must stop before starting a game process. Exit Steam and repeat.
3. Check the copied executable, `winmm.dll`, and staged mods. Inspect the per-process loader log for the expected mod count.
4. Check the engine log for the offline Steam markers and the actual Godot user data path below the test profile.
5. Save, then cold-start twice. Compare the run IDs and restored gameplay effect. Compare player-save and live-mod hashes before and after testing.
6. Exercise a workspace path with spaces and non-ASCII characters. Check a failed probe and a timeout for cleanup and unexpected windows or dialogs.
