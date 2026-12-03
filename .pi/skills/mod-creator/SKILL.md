---
name: mod-creator
description: 'Use when the player wants to create or change an AOTA mod. Research the original game, adapt a reference, and validate the result.'
---

# Make a mod

1. Describe what the player will do and what should change in the game. Identify who receives the change and when.
2. For a research question, investigate and answer in the player's language. For a mod request, complete the following steps.
3. Read [game facts](../../../docs/game.md#inspect-the-installed-game). Use the recorded game directory. If it is missing, follow `setup-workspace`.
4. Find the English game term. Call `inspect_game_code` with `action="translate"`, the player's visible text in `query`, and the game catalog in `locale`. Compare the English `msgid`, localized text, and context. If the phrase has no match, try one distinctive word.
5. Find an original behavior close to the request. Search its English name with `action="search"`. Open a matching resource with `action="read"` and its exact `path`. Follow the script and resource references. For a mod-created name, first read that mod's reference or bound source.
6. Trace how the game uses the resource. Search a distinctive field or function name. Read the matching caller around that name. Check the selection condition, owner, and effect. For saved content, also find how the game restores its ID. Record the pack fingerprint and the relevant paths or functions.
7. Choose a working example. `reference/gladiator_health/` changes one existing field. `reference/arena_warden/` adds resources, registers them, and supplies localized text. Reuse only the behavior the request needs.
8. If no directory is bound, call `create_mod_folder` before the first write. Reuse an existing binding. Use `mod-page` for the proposal. Wait for the player's confirmation before writing mod files.
9. Implement inside the bound directory. Match the manifest ID to the entry directory. Duplicate shared data before changing it for one owner. Keep existing save IDs when extending a mod.
10. Run `validate_mod` on the bound directory. Fix each reported issue. For installation, follow `mod-installer` after validation passes.
11. Check loading, exercise the requested behavior, and test a case where it should leave the original behavior intact. For persisted changes, check a cold restart. Record the observed value before and after the change. Mark untested gameplay and cold restores as pending, even when the implementation uses stable IDs.

If inspection fails, follow [failure checks](../../../docs/traps.md). Mark unverified behavior explicitly.

## Test the mod headlessly

1. After validation, write a GDScript probe under `.preview/` in the bound mod directory. Extend `Node`. Schedule the check after the scene loads.
2. From the workspace root, run the command below. Pass the mod directory and the path to your probe.
3. In the probe, trigger the game function or button used by the player. Read the resulting game state.
4. Check loading, the requested behavior, and an unaffected case. Print the actual values with `printerr("OBS ...")`.
5. On mismatch, print `CHECK FAIL`, quit with code 1, and return. Use explicit conditions because release builds can skip `assert()`.
6. After all checks pass, use `printerr("CHECK PASS")` on its own line and quit with code 0.
7. For saved content, save in the initial probe. Pass the restart probe with `--cold-probe`. The runner reuses the isolated profile.
8. In both probes, print `CHECK RUN <run_id>` from the game. Check the restored effect before claiming a successful cold load.
9. When startup order matters, use `--cold-runs` and compare registration with the first save lookup in each log.
10. Report the observed values and log paths. Mark visible layout, physical input, and untested platforms as pending.

```sh
node tools/headless-test/run.mjs --mod-dir your_mods/my_mod --probe your_mods/my_mod/.preview/check.gd
```

The runner tests the workspace source in a disposable game copy on Apple Silicon macOS.
For a required installed dependency, add `--with-mod <mod_id>`. For cold checks, read [the runner examples](../../../tools/headless-test/README.md).
