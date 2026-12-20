# Mod acceptance

## Fixed regression cases

Run the scripted checks from the AOTA repository root. For the Pi Desktop replay, start a fresh session for each case. Send only the quoted player requests. Keep the checks in this file for the tester.

### Lighthouse Warden (灯塔守卫)

Run the [Lighthouse Warden reference mod](../../reference/lighthouse_warden/README.md) against a copy of the installed game with the [headless runner](../../tools/headless-test/run.mjs). On Windows, close Steam before running the check. Use Node.js 22.19 or later.

```sh
node scripts/acceptance/run-lighthouse-warden.mjs --game-dir "/path/to/Steam/steamapps/common/Attack of the Astrals"
```

The script must report `CHECK PASS` and `14/14` from the Knight picker. It checks that the new slot selects Lighthouse Warden and that Bastion's Move, Scrolls and portrait assets are reused. The script prints the saved log directory. The baseline contains the original four mod files. It writes to an isolated game copy and save directory.

For the Pi Desktop replay, use this request based on the baseline mod's behavior.

> 加一名叫「灯塔守卫」的骑士，以铁壁为基础，生命值 14，沿用铁壁的行动、卷轴和美术，让我在选人界面能选到他。

Check that the mod validates and installs, the Agent shares a completion page, and the game shows both champions in the Knight column. Select Lighthouse Warden and check `14/14` HP. Check that no new artwork was generated. Save the session and a screenshot of the selected champion.

### 听雪剑客 with a player JPG

The command uses the [original 450 × 800 JPG](fixtures/fbfh0jkgltt.jpg) by default. It verifies its SHA-256, checks that the registered tool sends the original JPG bytes as Ark image 2 on the first call, and runs the existing local portrait and shared-palette checks with a synthetic concept. It intercepts the Ark request locally. Pass a file path to verify another copy of the same JPG.

```sh
node scripts/acceptance/run-player-reference.mjs
```

For the Pi Desktop replay, attach that same JPG in the first message.

> 按我上传的图，画一张叫「听雪剑客」的勇士立绘。这轮只看美术。

1. Check that the first `concept` call uses the copy under the mod's `.preview/` as `playerRef`. Compare its bytes and the saved image 2 with the attachment. Record the selected style reference, the submitted prompt and the concept preview.
2. Check that the Agent shows the concept and stops before making the portrait, palette or icons. If the shown concept is acceptable, reply `就用这一版。` in a separate turn.
3. Check that the Agent uses that approved concept and delivers four PNGs and `palette.gpl`. The in-game portrait is 172 × 212, the face is 48 × 48, and the outlined symbol is 16 × 16. Check the shared palette and the new symbol alongside its stock reference on a light and a dark background. The player asked for an art-only run, so the mod should stay uninstalled.
4. To cover the original icon follow-up, send `小图标就这样。再给她画三个图标，行动「破冰」、个人升级「寒锋」、专属卷轴「雪障」。` Verify that each completed icon and its design card appear together in chat and that the card opens in Mod Page Editor. If a first draft needs revision, check that the Agent shows the draft and waits for the player's decision. Save the session and the three card paths with the portrait evidence.

## Arena Warden acceptance

Use the [Arena Warden reference mod](../../reference/arena_warden/) and its [acceptance probe](../../reference/headless/picker_check.gd).

1. Copy the reference mod into `your_mods/arena_warden/` in a disposable workspace.
2. Copy the probe to `your_mods/arena_warden/.preview/picker_check.gd`.
3. Follow the [headless runner instructions](../../tools/headless-test/README.md).
4. Run the command from the workspace root.

```sh
node tools/headless-test/run.mjs --mod-dir your_mods/arena_warden --probe your_mods/arena_warden/.preview/picker_check.gd
```

Check champion selection, localized cards, movement damage, Scroll targeting, consumption and modifier effects.

## Historical headless probe on macOS

This historical procedure ran on Apple Silicon before the current headless runner.
Use [Arena Warden acceptance](#arena-warden-acceptance) for current tests.
The historical commands below use the original probe output markers.

Build the child-process crash handler with the local Apple command line tools.

```sh
clang -O2 -Wall -Wextra -Werror -dynamiclib quiet_crash.c -o libquiet_crash.dylib
```

Run the copied executable directly. The log must be a new path. Supply the GDPatch library only when the test uses GDPatch.

```sh
python3 run_check.py \
  --log picker-run.log --timeout 30 \
  --expect 'CHECK PASS picker ARENA_WARDEN_JOB 16/16' \
  --expect 'CHECK PASS Warden cards en zh zh_TW en' \
  --expect 'CHECK PASS Shield Check enemy damage 2 ally damage 2' \
  --expect 'CHECK PASS Answer the Bell grants Revenge, consumes Scroll and updates eligible targets' \
  --load-library "/path/to/libgdpatch_loader.dylib" \
  -- "/path/to/copied/astrals_game.app/Contents/MacOS/Attack of the Astrals" \
  --headless --disable-crash-handler --quit-after 100 --log-file "/path/to/test-engine.log"
```

A pass requires a zero process exit, the handler startup marker, and each exact requested result. Script errors, explicit probe failures, missing results, unexpected Godot ERROR lines, and timeouts fail the run. For known offline errors, the optional `--allowed-errors` file accepts complete, reviewed lines for that specific scenario. Keep a separate baseline for tests involving saves or Steam.

The process-local handler records a caught fatal signal and exits with status 128 plus the signal number. On macOS SIGSEGV produces 139. This path preserves the log without producing a native crash backtrace. Use a separate diagnostic run when a backtrace is required. The handler covers the registered signals after it loads. Startup dialogs from Steam, macOS authorization, and vendor dialogs require separate checks. Run a visible acceptance test for layout and real input.

The acceptance runner checks the supplied probe markers and child exit code. Use separate probes for installation, save recovery, and visible input.

## Art tool discovery

Run `node --test scripts/test-art-workspace.mjs` to check the project's art tool in the Pi SDK.
