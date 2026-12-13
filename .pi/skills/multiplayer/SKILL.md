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

## Open the room and check its port

1. Have the host select Multiplayer, then Host in the team picker. Check for the room code and the host log entry `[astral_trio] hosting on 127.0.0.1:39731`.
2. Astral Trio listens on loopback UDP port `39731`. If the game reports `UDP 39731 unavailable`, identify the listener before retrying. Use `lsof -nP -iUDP:39731` on macOS or `Get-NetUDPEndpoint -LocalPort 39731` in PowerShell on Windows. Close an old test room or probe that you started. Ask the player about an unrelated process before touching it.
3. Only clients running on the host computer can connect directly to `127.0.0.1:39731`. Use Playit for guests on another computer.

## Configure Playit for the player

1. Use the built-in `playit-multiplayer` skill for Agent setup and account linking. Use the already linked Agent when it is on the host computer. If the CLI is available, run `playit version` and `playit status`. Use `playit start` if the installed service is stopped and the player wants to host. Use `playit attach` to see the active tunnels and `playit attach --stdout` for service logs. Check the installed CLI help if an equivalent command differs.
2. Open [Playit Tunnels](https://playit.gg/account/tunnels). Reuse the tunnel the player chose for Astral Trio when it uses UDP and is assigned to this host's Agent. If a tunnel still serves another game, use a separate UDP tunnel for Astral Trio.
3. Fill in Origin Configuration for the player when the dashboard is available. Set **Local IP** to `127.0.0.1`, **Local Port** to `39731`, and **Proxy Protocol** to **None**. Keep the chosen region and use the public address Playit assigns. Check the saved origin and wait for the Agent to show the same target. When repurposing a probe tunnel, replace the probe port with the game's listener.
4. Give guests the public `hostname:port` and the game room code privately. Guests enter those values under Join on the main menu or team picker. After both guests join, the host confirms the team, leader and difficulty.
5. If a guest times out, check the game listener, then the Agent status and tunnel origin. Retry with the IPv4 address displayed for that same tunnel if joining by hostname fails. Use the built-in UDP round-trip test to isolate transport failures, then retry in the game. A probe reply confirms the UDP path for that sample. Confirm that a guest joins the real room and acts in battle.

## Check play

1. Have the host assign a guest. Preview a tile and confirm a Move on that guest.
2. Compare the sequence numbers and execution digests in the three game logs. Check that the other guest cannot act.
3. After a guest chooses Leave, check that the host controls that seat.
4. On timeout or mismatch, check that the host returns to the main menu. Record the last matching step.
5. Report the tested connection, seats, completed actions and remaining checks.
