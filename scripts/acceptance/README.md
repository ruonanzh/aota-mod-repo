# Headless mod acceptance on macOS

Verified with Attack of the Astrals 1.0.9, Steam build 27047438, on Apple Silicon. Use a separate test copy with its own writable save directory. The included probe selects Arena Warden in the team picker. It then executes Shield Check and casts Answer the Bell in a battle simulation. Register the probe as a Godot autoload in the test copy. Use an absolute script path in the test copy's override.cfg.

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

## Project art subagents

Run `node scripts/acceptance/art-subagents.mjs` from the workspace root. The default host is the sibling Pi Desktop checkout's installed Pi SDK.
Pass the SDK package directory as the first argument to use another compatible host.

The check copies the project configuration into a temporary workspace and uses an empty agent directory.
It starts a model fixture on a loopback port. Pi loads the project package and dispatches all three profiles in a single foreground batch.
The check exercises each private preview tool, checks the child tool lists and reads the ordered receipt in the parent.
It also checks the model-only boundary for direct dispatch while codemode is enabled.
