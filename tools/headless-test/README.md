# Test a mod in an isolated game

Run from the AOTA workspace root on Apple Silicon macOS with Node 22.18 or later and Apple command line tools.
Use a recorded game directory and validate the mod sources first. The runner currently supports Apple Silicon macOS.

The runner copies the game app, stages the workspace mod and named dependencies, and starts the executable directly with GDPatch.
Each invocation uses its own offline home and save directory. The runner deletes the disposable game and profile after the last process exits.
Logs remain in the mod directory under `.preview/headless-runs/`.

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
Use `--with-mod` once for each required active mod in the recorded installation.
