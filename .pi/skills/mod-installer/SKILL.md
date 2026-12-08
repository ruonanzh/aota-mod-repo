---
name: mod-installer
description: 'Use when the player wants to install, try, or uninstall a workspace mod. Covers game files, restart, and gameplay checks.'
---

# Install a mod into the game

**Goal**. Install or uninstall the game copy requested by the player.

## 1. Install

After `validate_mod` passes, run `install_mod modDir=your_mods/<mod_directory_name>`. If GDPatch setup is incomplete, follow `setup-workspace`.

Check the installed manifest and entry at the path reported by `install_mod`. See [game facts](../../../docs/game.md) for the layout.

## 2. Uninstall

When the player requests removal, run `install_mod` with the same `modDir` and `action="uninstall"`. The workspace source stays available for reinstallation.

If the tool reports changed or unrecorded files, tell the player which copy needs review.

## 3. Restart

Ask the player to restart the game through Steam after installation or removal. On the tested macOS setup, Steam starts the game through the GDPatch launcher.

## 4. Check the log

When checking a new installation, read the current launch log. Use the mod's own startup message to identify that mod. A GDPatch mod count only shows that the loader found mods.

On macOS, the game log is at `~/Library/Application Support/attack_of_the_astrals/logs/godot.log`.

## 5. Check capability behavior

Open the team picker and check the requested change. For example, select Gladiator and check 18 HP when testing the Gladiator Health reference.

For a new champion, check the roster, select the champion in its role, and check that it enters battle. After removal, use a fresh run to check the original roster. Reinstall the mod before resuming a run that contains its champion.

Say whether each result came from visible play or a headless run. See [failure checks](../../../docs/traps.md) if the result differs.

Use `mod-page` for a finished-mod summary only when the session has a writable bound mod directory. Otherwise, summarize in text.
