# Astral Trio

Three players share one Attack of the Astrals run. Each computer runs the native battle locally.
The host supplies the roster, campaign data and initial random state. Only the host saves progress.
Use the same game build, gameplay mods and Astral Trio version on all three computers.

## Start a room

1. Copy `gdpatch_mod.toml` and `data/` into `your_mods/astral_trio/`. Follow [mod installation](../../.pi/skills/mod-installer/SKILL.md).
2. Start a run on the host. The host needs a profile that reaches the team picker.
3. Select **Multiplayer**, then **Host**. The game opens the [host control page](http://127.0.0.1:39732/) in the default browser. Use **Copy room code** to copy the current code. The default listener is UDP `127.0.0.1:39731`.
4. For local testing, enter `127.0.0.1:<local-port>` on each isolated guest.
5. For Internet play, use the built-in `playit-multiplayer` skill. Forward UDP to the room on the same computer.
6. Give both friends the public `hostname:port` and the eight-character **Room code** shown in the lobby privately.
7. Guests select **Join room** on the main menu or **Join** under Multiplayer in the team picker.
8. Keep the host game and the Playit Agent running throughout Internet play.

### Match the host to an existing tunnel

Before hosting, ask the AOTA Agent to match Astral Trio to your Playit tunnel. The shared Playit skill checks the Agent, tunnel and public route. The AOTA skill uses the tunnel's **Local Port** on the host. Guests always use the public address and room code. Keep Proxy Protocol set to None.

From a configured AOTA workspace, run `node scripts/trio-port.mjs show`, `node scripts/trio-port.mjs set 39055` or `node scripts/trio-port.mjs reset`. Replace 39055 with the verified UDP destination port. To test this setting in three isolated copies, run `node scripts/acceptance/trio.mjs --edge --server-port 39055`.

For a standalone installation, save `{"server_port":39055}` as UTF-8 in `GDPatch/astral_trio_server.json` beside the mods directory. Find GDPatch beside the Windows game executable or in `astrals_game.app/Contents/MacOS/` on macOS. Use an integer from 1024 through 65535. Close the room and host again. Remove the file to restore 39731. An invalid file blocks hosting until you fix or remove it.

## Play

1. Click an unlocked portrait in your role or use the lobby arrows. The host verifies the choice and updates all screens. The host controls the Knight.
2. The first guest controls the Mage. The second controls the Rogue.
3. After both guests join, the host confirms the team, chooses a leader and selects a difficulty.
4. The host selects an available seat and confirms above the Scrolls. The host can also assign the seat from the local [control page](http://127.0.0.1:39732/).
5. The active player moves the pointer over tiles to preview a path. Click a target tile to commit. The game previews locally while you move the pointer.
6. Hover over a Scroll in the original bottom-right panel to preview it. Click its icon to cast.
7. Use `W`, `A`, `S` or `D` to select the top, left, bottom or right slot. Press Space to cast.
8. Move off the icon, right-click or press `X` to cancel the preview. The current champion keeps control.
9. Keep playing your champion after a Move or Scroll. Use **Cancel** to clear targeting and **Target** to select again. Scrolls use the shared inventory. If a Move becomes available again, targeting resumes automatically.
10. Select **End action** to hand control back to the host. The host can assign another champion or cast a Scroll. When all Moves are spent, the host can advance the team turn.
11. The host handles rewards and turn controls. Hold `M` to view the map and press `Esc` to toggle settings.
12. Guests use **Leave** to exit. When the host returns to the main menu, the room closes.

Turn restart is disabled for everyone in multiplayer. Cancel only dismisses a preview. Confirmed Moves and Scrolls remain spent.

The animated seat markers identify the Knight in gold, the Mage in blue and the Rogue in pink.
The markers follow the champions. While targeting, only the acting champion has a marker.
The right side of the battlefield holds the multiplayer controls above the Scroll prompts.

See the [network protocol](PROTOCOL.md) for message fields, acknowledgments and reconnect behavior.

## Network acceptance

Start with three isolated game copies on one computer. This checks synchronization and simulates network faults. Then use three computers to test the public route with manual input. The room binds to `127.0.0.1`, so a second computer joins through Playit even if it shares the host's LAN.

### Local regression

Record the game directory and validate `your_mods/astral_trio/`. Run each command separately from the workspace root with Node.js 22.19 or later. Close any existing Astral Trio host on that computer so the test can bind the room port.
Each command opens three isolated game windows with offline Steam and local networking. On Windows, exit Steam first.

```sh
node scripts/acceptance/trio.mjs
node scripts/acceptance/trio.mjs --edge --layout
node scripts/acceptance/trio.mjs --lag
node scripts/acceptance/trio.mjs --timeout
node scripts/acceptance/trio.mjs --desync
node scripts/acceptance/trio.mjs --campaign --layout
node scripts/acceptance/trio.mjs --outage
node scripts/acceptance/trio.mjs --resume
node scripts/acceptance/trio.mjs --idle
node scripts/acceptance/trio.mjs --combo --layout
node scripts/acceptance/trio.mjs --campaign --layout --drop-previews
```

The first run compares every command digest and the three local game states after the first enemy turn.
The second checks room rejection, control page updates, and dashboard assignment. It also checks native Scroll input, disconnect handling, host shortcuts and blocked turn restart.
The third adds 40 to 48 milliseconds per direction and drops every 19th datagram on the loopback routes.
The fourth blocks replies from 3P and checks the 20-second command timeout. The fifth changes health in one guest process and checks that the session ends on a state mismatch.
The campaign test plays through victory or defeat with three isolated clients. It accelerates animations and uses native Move previews.
The test compares battle commands, camp updates and the final campaign result. Check the host log for the outcome and battle count.
The outage test blocks the first 10 seconds of the 3P handshake, then interrupts lobby traffic for 12 seconds. It checks automatic join retry, seat retention and synchronized play through the enemy turn.
The resume test drops outgoing 3P packets for 12 seconds after delegation. It checks that 3P resumes the same step and that all three traces agree.
The idle test cuts 3P traffic for 25 seconds while everyone waits, then checks that all seats can still play.
The combo test gives the test party Heroize. It checks that 2P can cancel targeting, select again, move, cast Heroize, move again and cast Rush before handing back control.
Use `--drop-previews` to suppress every battle preview packet and verify that committed actions still agree.
Add `--layout` to measure control bounds, Scroll clearance and marker animation during a run.
An ordinary run passes when the command reports matching execution digests and final state. An intentional failure passes when it reports that the session ended for the expected reason. Check the printed `Evidence:` directory for `1.engine.log`, `2.engine.log` and `3.engine.log`. The runner also checks that fresh guest profiles created no saves.
The macOS test allows network sockets for the copied games. The standard headless runner blocks sockets.

### Measure preview latency and loss

Run each command separately from the workspace root. All three games use the same computer clock.

```sh
node scripts/acceptance/trio.mjs --preview
node scripts/acceptance/trio.mjs --preview --lag
node scripts/acceptance/trio.mjs --preview --preview-loss
node scripts/acceptance/trio.mjs --preview --drop-previews
```

Set `TRIO_PUBLIC_ADDRESS` to the host's Playit endpoint for a public run with `--preview` alone.
Use a tunnel that forwards UDP to the test host on the selected port (default 39731). Clear the variable before running local tests.
Both guests use the specified endpoint. The room code stays local to the test.

2P generates 20 tile hovers, 10 skill changes, 10 Scroll previews and 10 cancellations.
The test waits 120 ms between settled samples and checks that the request counter stays fixed.
The final Scroll cast must give all three games identical state. Only battle opening and the cast require execution digests.

The loss test delays each direction by 40 to 48 ms and discards every fourth numbered preview from 2P.
The drop-all test discards every preview from 2P. The lag test drops every nineteenth UDP datagram, including other traffic.

Open `preview.json` in the printed evidence directory. It groups samples by kind and seat.
Latency runs from the input event to the first matching Godot post-draw callback.
The probe requests an offscreen draw for occluded windows. Display scanout and physical input latency are outside this measurement.
P50, P95 and maximum include only matching frames. Raw timestamps use microseconds.
A missing serial counts a preview that never reached the receiving game's preview handler.
This includes transport drops and stale packets filtered by the receiver.
Compare delivered, applied and drawn counts to identify rejection or replacement before drawing.

### Public playtest on three computers

1. Use the same game build, Astral Trio version and gameplay mods on all three computers. Open each game and confirm that the multiplayer entry appears. Set aside test profiles. Give each guest an existing solo run, close the games and record the guest save filenames, SHA-256 hashes and modification times. Record the host's starting run history and unlocks.
2. On the host computer, start the room and use the built-in `playit-multiplayer` skill to verify a UDP tunnel to `127.0.0.1:<local-port>`. Check that the Agent and tunnel are online. Keep the host's game and Agent running. Use at least one guest on a different Internet connection, such as a phone hotspot. Both guests join with the assigned public `hostname:port` and the room code.
3. Enter one wrong eight-character code before a valid join. Check that the game rejects it and lets the guest retry. Join one guest at a time. Check that the first becomes 2P Mage and the next becomes 3P Rogue, and that the host can confirm only after both join. Use at least one champion that the host has unlocked and a guest has yet to unlock. Check that all three see the host's roster and the same selections. Pick a leader and difficulty, then enter the first battle.
4. Assign each seat in turn. Try one assignment from the host's local control page and one from the game UI. Each seat should complete a native Move and a Scroll when available. On a guest turn, move in and out of a tile preview, switch or cancel a Scroll, then confirm. Try clicking the same Scroll twice quickly. The Scroll should be spent once on all three games. Have the other guest try to act during that turn and check that the battle stays at the same step. Check that `M` and `Esc` work for the host and that `R` cannot restart a multiplayer turn.
5. Keep all three players in the room through the ending. Compare enemy turns, random effects, health, positions, Scroll charges and remaining actions after each battle. At camp, take at least one reward and one Upgrade. Compare the resulting inventory and party level at the next battle. Follow at least one route or region transition. Compare the final result, experience and battle count on all three games. Record any scenario the run did not reach as untested.
6. Return to the main menu from the host. Check that the guests leave the room and the control page clears its room code. Copy the game logs before restarting. Close and relaunch all three games. Check the host's new history entry and any unlocks earned by the run. On each guest, compare the save filenames, hashes and modification times with the pre-test snapshot. Then check that Continue opens the original solo run.

### Disconnect and recovery

Use a fresh room for each case and get to a battle before interrupting play.

| Case | Test step | Pass condition |
| --- | --- | --- |
| Planned guest departure | 3P selects **Leave** during its turn. | 3P returns to the menu. The host takes over 3P and the remaining players finish the turn. A spent Move or Scroll stays spent. |
| Unexpected connection loss | Disconnect 3P's test device from the network while the room is waiting on a new action. Restore its connection after the session ends. | The host shows a disconnect or timeout and returns to the menu. Guests who receive the close notice exit. An isolated guest can select Leave. Start a fresh room and verify that both guests can rejoin and complete a Move. |
| Host exits | The host returns to the main menu using the game menu during a battle. | The room closes on both guests. The control page waits and shows a new code when the host opens another room. |
| Temporary delay and loss | Run `--lag` locally. Add `--edge` to repeat Scroll and departure checks on the same delayed routes. | Acknowledged commands execute once and all participating clients agree on the state. |

### Check the evidence

- Keep one game log per seat. On macOS, the standard game log is `~/Library/Application Support/attack_of_the_astrals/logs/godot.log`. The three local test copies write their own logs. In the game data directory, the account's save files include `player_profile.save`, `player_history.save` and `player_run.save` when a run is active.
- Extract the `TRIO <step> <action> <sha256>` lines in order. For a full session, all three traces must be nonempty, consecutive from step 1, and identical through `finish`. After a deliberate departure, compare the guest trace through its last participation and compare the two remaining traces to the end of the test. On a mismatch, record the first differing or missing step and the corresponding player action.
- Record build, mod version, OS, connection route, expected and observed results, the first failure if any, and the save comparison. Capture the lobby, a guest action, camp and the ending locally if the report needs screenshots. Compare with the [0.5.0 baseline](../../scripts/astral-trio-0.5.0-baseline.md). That baseline covers local macOS testing. Record public Playit and Windows results separately once exercised.

## Connection checks

The control page uses loopback TCP port `39732`. It clears the code when the room closes and shows the new code when the host opens another room. Only the game UDP port belongs in Playit.
ENet delivers reliable ordered commands and disposable previews on separate channels. Each battle command includes the host seed and the world, reward and battle generator states.
The host checks the acting seat, selected slot and casting conditions.
Each computer executes the command and computes a SHA-256 digest from its own game state.
The host waits for matching execution acknowledgments before accepting another command.
At camp the host draws and selects rewards. Guests receive the choices and load the resulting inventory into memory.
Each guest checks its own experience, level, Scrolls, Upgrades, Zodiac Moves and random state against the host.

If a guest selects Leave, the host takes that seat. A transport disconnect starts an automatic reconnect in the running client.
The host reserves each seat until a player leaves or a game update times out.
A pending receipt shows a waiting message after six seconds. An idle room has no turn timer.
A returning guest checks the last committed digest, then applies a missing command or resends its receipt.
Joining, lobby updates and gameplay commands share a 20-second acknowledgment timeout. Idle reconnects have no deadline.
After 20 seconds without a required acknowledgment, a lobby can release the missing seat. In battle a timeout or state mismatch ends the session.
A restarted client needs a new invitation. Keep the game open while it reconnects.
Check the last matching step in the three logs. A new room admits new guests.
The host can continue a saved run through the normal single-player menu.
For UDP timeouts, follow the built-in Playit checks. After testing, confirm that a guest completes a Move in the game.
