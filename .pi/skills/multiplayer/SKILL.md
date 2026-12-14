---
name: multiplayer
description: Use when a player wants to build, host, join, or troubleshoot a three-player Attack of the Astrals mod.
---

# Play Astral Trio

Identify the host and connection type from the session. Ask the player only for details you cannot determine.

## Prepare the mod

1. Start with [Astral Trio](../../../reference/astral_trio/README.md). Copy the manifest and `data/` into an unused `your_mods/astral_trio/` directory.
2. For changes, follow [mod creation](../mod-creator/SKILL.md). Use the same game build and mod versions on all computers.
3. Run `validate_mod` on the mod directory. For installation, follow [mod installation](../mod-installer/SKILL.md) on each computer.

## Prepare the host port

1. For Internet play, use the built-in `playit-multiplayer` skill for Agent setup, Claim, discovery, dashboard changes and route verification. Select the enabled tunnel for this game on this computer. Require UDP, local IP `127.0.0.1` and Proxy Protocol None. Have the shared skill verify unknown settings. Preserve unrelated tunnels. If the intended tunnel is ambiguous, resolve its identity before writing.
2. Run `node scripts/trio-port.mjs show` from the workspace. Astral Trio 0.8.1 and later read `GDPatch/astral_trio_server.json` on each Host attempt. Use the verified tunnel's local port (1024–65535). For a new tunnel, give the shared skill the configured port or the default `39731`. For local play, skip Playit. Check the listener before changing an active room.
3. On the host only, run `node scripts/trio-port.mjs set <local-port>` before opening the room. Use `reset` to restore the default. On conflict, identify the owner with the shared skill. Leave unrelated processes running. Keep the control page on local TCP 39732. Use the shared skill to verify the selected public route while the UDP port is free.

## Open the room and check its port

1. Select Multiplayer, then Host in the team picker. Check the room code and the log entry `[astral_trio] hosting on 127.0.0.1:<local-port>`. Reopen the room to apply a change.
2. For Internet play, have the shared skill inspect the actual UDP listener and compare it with the selected tunnel destination.
3. Guests on the same computer can use `127.0.0.1:<local-port>`. Remote guests use the public port assigned by Playit.
4. Give guests the public `hostname:port` and the game room code privately. Guests enter those values under Join on the main menu or team picker. After both guests join, the host confirms the team, leader and difficulty.
5. If a guest times out, check the game listener, then the Agent status and tunnel origin. Retry with the IPv4 address displayed for that same tunnel if joining by hostname fails. Use the built-in UDP round-trip test to isolate transport failures, then retry in the game. A probe reply confirms the UDP path for that sample. Confirm that a guest joins the real room and acts in battle.

## Check play

1. Have the host assign a guest. Preview a tile and confirm a Move on that guest.
2. Compare the sequence numbers and execution digests in the three game logs. Check that the other guest cannot act.
3. After a guest chooses Leave, check that the host controls that seat.
4. On timeout or mismatch, check that the host returns to the main menu. Record the last matching step.
5. Report the tested connection, seats, completed actions and remaining checks.
