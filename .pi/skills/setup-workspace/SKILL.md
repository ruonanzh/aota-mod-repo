---
name: setup-workspace
description: 'Use for initial setup, after the game path or machine changes, or when the player asks whether the workspace is ready.'
---

# Get the workspace ready

**Goal**. Record the game path and check the prerequisites for installing mods.

## 1. Required input

Find the game yourself first. Ask for the game directory only when discovery fails.

| Item | Default |
|---|---|
| Game directory | Run `try_set_game_dir` with no arguments. It scans the Steam libraries. |
| GDPatch runtime | Run `check_runtime` after `check_game_paths` returns PASS. |

## 2. Steps

During setup, run each step separately. Wait for its result before starting the next step.

1. Run `try_set_game_dir`. If discovery fails, ask for the install directory and record it with `set_game_dir`.
2. Once the path is recorded or confirmed, run `check_game_paths` without arguments. This checks both recorded paths together.
3. If the path check fails, follow its recovery instruction and repeat the check.
4. Only after `check_game_paths` returns PASS, run `check_runtime`. If setup is missing, run `install_runtime` and check the runtime again.

If `install_runtime` reports a Steam launch option to apply, use the exact value it supplies. Preserve unrelated options. Run `check_runtime` again after the change. An empty active mods directory is valid.

## 3. Acceptance

- The game directory and derived mod install directory are recorded.
- `check_game_paths` returns PASS for the recorded paths.
- `check_runtime` returns PASS for the loader, the active and disabled directories, and any required launch configuration.

## 4. Common errors

| Symptom | Action |
|---|---|
| Discovery finds no game | Ask the player for the install directory. Record it with `set_game_dir`. |
| The runtime is incomplete | Run `install_runtime`. Check the result with `check_runtime`. |
| The runtime detects a conflicting loader or launch option | Preserve the conflicting file or setting and use the tool's recovery instruction. |

See [game facts](../../../docs/game.md) for the runtime directories. Native Windows acceptance is pending.
