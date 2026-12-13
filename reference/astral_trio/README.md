# Astral Trio

Three players share one Attack of the Astrals run. The host owns the simulation, unlocks, random outcomes and saves.
Guests see the host's game viewport and send game commands. The host also shares the in-game menus shown during play.
Use the same mod version on all three computers.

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
5. The active guest moves the pointer over tiles to preview a path. Click the previewed tile or **Move** to commit.
6. For a Scroll, select its name and check the preview. Select **Cast Scroll** when the game permits it.
7. After a Move, cancellation or Scroll, the host assigns the next available champion. The host handles rewards and turn controls.
8. Only the host controls restart, menus and the shared save. Returning to the main menu closes the room.

## Local acceptance

After validation, run the following commands from the workspace root with the sample in `your_mods/astral_trio/`.
Each command opens three isolated game windows with offline Steam and local networking. On Windows, exit Steam first.

```sh
node scripts/acceptance/trio.mjs
node scripts/acceptance/trio.mjs --edge
node scripts/acceptance/trio.mjs --lag
```

The first run compares all three game states after the first enemy turn.
The second checks room rejection, dashboard assignment, Scroll casting, disconnect handling and turn restart.
The third adds 40 to 48 milliseconds per direction and drops every 200th datagram on the loopback routes.
Each run checks guest saves and keeps logs and screenshots under the sample's `.preview/` directory.
The macOS test allows network sockets for the copied games. The standard headless runner blocks sockets.

## Connection checks

The control page uses loopback TCP port `39732`. Only the game UDP port belongs in Playit.
Guests run a paused local game with a shared picture and live controls. The stream carries game graphics at up to ten frames per second.
Allow upload bandwidth for both guests. Sound and voice chat are outside the stream.

If a guest leaves during play, the host takes that seat. A new room admits new guests.
The host can continue a saved run through the normal single-player menu.
For UDP timeouts, follow the built-in Playit checks. After testing, confirm that a guest completes a Move in the game.
