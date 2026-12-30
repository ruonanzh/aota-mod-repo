---
name: mod-installer
description: 'Use when the player requests installation or an update of a workspace mod. Covers installation, restart, loading and gameplay checks.'
---

# Install or update a mod

## Get installation approval

Install or update a mod only when the player agrees.
Approval of a mod proposal covers development only.
For an isolated test, follow `mod-creator`.

## Install the current project

1. Run `validate_mod` on the current project.
2. If GDPatch setup is incomplete, follow `setup-workspace`.
3. After validation passes, install the current project.

`install_mod`

```json
{
  "modDir": "your_mods/arena_warden"
}
```

Use the same call for updates. An update replaces the recorded game copy.
Files added directly to that copy may be lost.

## Report the result

1. Use the mod ID, actual installation path and enabled status returned by `install_mod`.
2. If the installer chose another directory, tell the player where it installed the mod.
3. If the mod remains disabled, tell the player before checking gameplay.
4. If another mod uses the same ID, explain the conflict. Get approval before changing the ID.
5. If installation fails, follow the reported `NEXT` step. Preserve other projects and player files.

## Restart the game

After installation or update, ask the player to restart the game through Steam.
On the tested macOS setup, Steam starts the game through the GDPatch launcher.

## Check loading

Check the game log only after the player restarts the game. Use the mod's own startup message to identify that mod. A GDPatch mod count only shows that the loader found mods.

On macOS, the game log is at `~/Library/Application Support/attack_of_the_astrals/logs/godot.log`.

## Check gameplay

Open the team picker and check the requested change. For example, select Gladiator and check 18 HP when testing the Gladiator Health reference.

For a new champion, check the roster, select the champion in its role, and check that it enters battle.
For an update, check the changed behavior and an unaffected case.

Say whether each result came from visible play or a headless run. See [failure checks](../../../docs/traps.md) if the result differs.

Use `mod-page` for a finished-mod summary only when the session has a writable bound mod directory. Otherwise, summarize in text.
