---
name: mod-installer
description: 'Use when the player wants to install or try a mod. Covers artifacts, enabled state, restart, loader logs, and the team picker.'
---

# Install a mod into the game

**Goal**. Load the mod and check its artifacts and behavior.

## 1. Install

Run `install_mod modDir=your_mods/<name>` after `validate_mod` passes. If GDPatch setup is incomplete, follow `setup-workspace`.

Check the installed manifest and entry at the path reported by `install_mod`. See [game facts](../../../docs/game.md) for the layout.

## 2. Check enabled state

GDPatch loads mods from the active `mods/` directory. The workspace keeps inactive mods in the sibling `disabled/` directory.

If the mod is inactive, tell the player how to enable it. Move only that mod from `disabled/` to `mods/`. If the mod has a `gdpatch_disabled` marker, delete the marker. Restart after enabling the mod.

## 3. Restart

Quit the game and start it again through Steam. On the tested macOS setup, Steam starts the game through the GDPatch launcher.

## 4. Check the log

Read the current launch log. Use the mod's own startup message to identify that mod. A GDPatch mod count only shows that the loader found mods.

On macOS, the game log is at `~/Library/Application Support/attack_of_the_astrals/logs/godot.log`.

## 5. Check capability behavior

Open the team picker and check the requested change. For example, select Gladiator and check 18 HP when testing the Gladiator Health reference.

For a new champion, check the roster, select the champion in its role, and check that it enters battle. Use a clean run to compare behavior with the test mod inactive. Keep the mod active when resuming a run that contains its champion.

Say whether each result came from visible play or a headless run. See [failure checks](../../../docs/traps.md) if the result differs.

Use `mod-page` for a finished-mod summary only when the session has a writable bound mod directory. Otherwise, summarize in text.
