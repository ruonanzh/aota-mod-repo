---
name: setup-workspace
description: 'Use on first use, after a machine change, or when the player asks whether the game path and GDPatch are ready.'
---

# Get the workspace ready

**Goal**. Record the game path and check the prerequisites for installing mods.

## 1. Required input

Find the game yourself first. Ask for the game directory only when discovery fails.

| Item | Default |
|---|---|
| Game directory | Run `try_set_game_dir` with no arguments. It scans the Steam libraries. |
| GDPatch runtime | Run `check_runtime` after recording the game path. |

## 2. Steps

1. Run `try_set_game_dir`. If discovery fails, ask for the install directory and record it with `set_game_dir`.
2. Run `check_game_paths` to check the recorded game path. It writes nothing.
3. Run `check_runtime`. If it reports missing setup, run `install_runtime` and repeat `check_runtime` after installation.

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
