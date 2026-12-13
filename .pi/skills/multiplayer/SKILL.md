---
name: multiplayer
description: Use when a player wants to build, host, join, or troubleshoot a three-player Attack of the Astrals mod.
---

# Play Astral Trio

Ask who will host and how the three players will connect. For a setup question, explain the relevant steps.

## Prepare the mod

1. Start with [Astral Trio](../../../reference/astral_trio/README.md). Copy the manifest and `data/` into an unused `your_mods/astral_trio/` directory.
2. For changes, follow [mod creation](../mod-creator/SKILL.md). Use the same game build and mod versions on all computers.
3. Run `validate_mod` on the mod directory. For installation, follow [mod installation](../mod-installer/SKILL.md) on each computer.

## Connect

1. The host opens Multiplayer in the team picker and selects Host. Check that the room shows a code.
2. For Internet play, use the built-in `playit-multiplayer` skill for installation, account linking, tunnel setup and timeout checks.
3. Point the UDP tunnel at `127.0.0.1:39731` on the host. Give guests the public address, public port and room code privately.
4. Guests select Join on the main menu or team picker. Enter `hostname:port` and the code.
5. Each player chooses a champion. After both guests join, the host confirms the team, leader and difficulty.

## Check play

1. Have the host assign a guest. Preview a tile and confirm a Move on that guest.
2. Compare the sequence numbers and execution digests in the three game logs. Check that the other guest cannot act.
3. After a guest chooses Leave, check that the host controls that seat.
4. On timeout or mismatch, check that the host returns to the main menu. Record the last matching step.
5. Report the tested connection, seats, completed actions and remaining checks.
