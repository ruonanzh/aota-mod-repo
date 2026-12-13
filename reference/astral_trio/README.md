# Astral Trio

Three players share one Attack of the Astrals run. Each computer runs the native battle locally.
The host supplies the roster, campaign data and initial random state. Only the host saves progress.
Use the same game build, gameplay mods and Astral Trio version on all three computers.

## Start a room

1. Copy `gdpatch_mod.toml` and `data/` into `your_mods/astral_trio/`. Follow [mod installation](../../.pi/skills/mod-installer/SKILL.md).
2. Start a run on the host. The host needs a profile that reaches the team picker.
3. Select **Multiplayer**, then **Host**. The room listens on `127.0.0.1:39731` over UDP.
4. For local testing, enter `127.0.0.1:39731` on each isolated guest.
5. For Internet play, use the built-in `playit-multiplayer` skill. Forward UDP to the room on the same computer.
6. Give both friends the public `hostname:port` and eight-character room code privately.
7. Guests select **Join room** on the main menu or **Join** under Multiplayer in the team picker.
8. Keep the host game and the Playit Agent running throughout Internet play.

## Play

1. Use the arrows to choose an unlocked champion in your role. The host controls the Knight.
2. The first guest controls the Mage. The second controls the Rogue.
3. After both guests join, the host confirms the team, chooses a leader and selects a difficulty.
4. The host selects an available seat and confirms above the Scrolls. The host can also assign the seat from the local [control page](http://127.0.0.1:39732/).
5. The active player moves the pointer over tiles to preview a path. Click the previewed tile or **Move** to commit.
6. Hover over a Scroll in the original bottom-right panel to preview it. Click its icon to cast.
7. Use `W`, `A`, `S` or `D` to select the top, left, bottom or right slot. Press Space to cast.
8. Move off the icon, right-click or press `X` to cancel the preview. The current champion keeps control.
9. After a Move or Scroll, the host assigns the next available champion. The host can also cast between assignments.
10. The host handles rewards and turn controls. Hold `M` to view the map and press `Esc` to toggle settings.
11. Guests use **Leave** to exit. When the host returns to the main menu, the room closes.

Turn restart is disabled for everyone in multiplayer. Cancel only dismisses a preview. Confirmed Moves and Scrolls remain spent.

The animated seat markers identify the Knight in gold, the Mage in blue and the Rogue in pink.
The markers follow the champions. While targeting, only the acting champion has a marker.
The right side of the battlefield holds the multiplayer controls above the Scroll prompts.

## Local acceptance

After validation, run the following commands from the workspace root with the sample in `your_mods/astral_trio/`.
Each command opens three isolated game windows with offline Steam and local networking. On Windows, exit Steam first.

```sh
node scripts/acceptance/trio.mjs
node scripts/acceptance/trio.mjs --edge
node scripts/acceptance/trio.mjs --lag
node scripts/acceptance/trio.mjs --timeout
node scripts/acceptance/trio.mjs --desync
node scripts/acceptance/trio.mjs --campaign
```

The first run compares every command digest and the three local game states after the first enemy turn.
The second checks room rejection, dashboard assignment, native Scroll input, disconnect handling, host shortcuts and blocked turn restart.
The third adds 40 to 48 milliseconds per direction and drops every 19th datagram on the loopback routes.
The fourth cuts traffic to the third seat. The fifth changes health in one guest process.
The campaign test plays through victory or defeat with three isolated clients. It accelerates animations and uses native Move previews.
The test compares battle commands, camp updates and the final campaign result. Check the host log for the outcome and battle count.
Add `--layout` to measure control bounds, Scroll clearance and marker animation during a run.
Each run checks guest saves and keeps diagnostic logs under `.preview/`.
The macOS test allows network sockets for the copied games. The standard headless runner blocks sockets.

## Connection checks

The control page uses loopback TCP port `39732`. Only the game UDP port belongs in Playit.
ENet delivers ordered UDP commands. Each battle command includes the host seed and the world, reward and battle generator states.
The host checks the acting seat, selected slot and casting conditions.
Each computer executes the command and computes a SHA-256 digest from its own game state.
The host waits for matching execution acknowledgments before accepting another command.
At camp the host draws and selects rewards. Guests receive the choices and load the resulting inventory into memory.
Each guest checks its own experience, level, Scrolls, Upgrades, Zodiac Moves and random state against the host.

If a guest selects Leave, the host takes that seat. A network timeout or state mismatch ends the session.
Check the last matching step in the three logs. A new room admits new guests.
The host can continue a saved run through the normal single-player menu.
For UDP timeouts, follow the built-in Playit checks. After testing, confirm that a guest completes a Move in the game.
