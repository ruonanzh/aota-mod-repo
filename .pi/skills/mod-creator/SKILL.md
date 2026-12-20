---
name: mod-creator
description: 'Use when the player asks to create or change an AOTA mod. Inspect the game, implement the change, validate it, and test it.'
---

# Make a mod

## Start with the request

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

1. Read [the documentation index](../../../docs/INDEX.md) and open the entry matching the request. Prefer game code, original resources, and current behavior when they differ from the guide.
2. For a research-only question, use the lookup steps below. Answer in the player's language and stop. For a reported failure, distinguish the documented case from the player's run. State which cause remains unconfirmed and what evidence would distinguish it.
3. Identify the target, the requested change, and the behavior the player wants to preserve.
4. Use the closest reference. Use `inspect_game_code` to check the current behavior and the proposed change.
5. When you can explain the change and its effects, present the proposal. Defer implementation and test setup research.
6. If needed, bind a directory with `create_mod_folder` before the first write.
7. Follow `mod-page` to write the proposal under `.preview/`. Skip the maintainer directory `scripts/` during mod sessions.
8. Show the page to the player and end the turn. Write only the proposal page before confirmation.
9. After confirmation, implement and validate the change. Then prepare and run the headless test.

## Look up an open question

1. Use the recorded installation. If its path is missing, follow `setup-workspace`.
2. For a localized or ambiguous term, use `inspect_game_code` to find its English `msgid` and catalog context. For a mod-created name, read its reference or bound source.
3. Before each lookup, identify the missing fact. Reuse facts established earlier in the session.
4. If you know the resource path, read it directly. Otherwise, search its English name.
5. For a short script, read it directly. For a specific function, search the known script with `path` and `query`.
6. Use `context` to include the relevant conditions and effects. Search the entire pack only when the location is unknown.
7. To read a script range, use `path`, `offset` and `limit`. Use the source line number as `offset`.
8. To filter resource or scene fields, use `read` with `query`.
9. If a required field is missing, check the resource's script and base class.
10. If behavior remains unclear, inspect the relevant caller or implementation.
11. Stop when the evidence answers the current question. Continue only if an unresolved fact could change your next decision.
12. Record the pack fingerprint and relevant paths.

For example, which champion receives Guard’s effect when the player casts the Scroll? Use the calls below with `inspect_game_code`.

| Question | Arguments |
|---|---|
| What English name matches the displayed Chinese text? | `{"action":"translate","locale":"zh","query":"守护"}` |
| Where does the game define Guard? | `{"action":"search","query":"guard"}` |
| Which script implements the Scroll? | `{"action":"read","path":"res://content/champions/bastion/spells/guard/guard.tres"}` |
| How does Guard choose eligible champions? | `{"action":"search","path":"res://content/champions/bastion/spells/guard/Spell_Guard.gd","query":"func _set_spell_impacts","context":6}` |
| How many eligible champions receive the effect? | `{"action":"search","path":"res://content/champions/bastion/spells/guard/Spell_Guard.gd","query":"func _execute_spell_logic","context":3}` |
| How can you inspect more code around a matching line? | `{"action":"read","path":"res://content/champions/bastion/spells/guard/Spell_Guard.gd","offset":20,"limit":15}` |

Use the line number returned by search. Start a few lines earlier when you need the preceding condition.

For a pool question, check the job resource instead. For example, Bastion's `spell_pool` includes Guard.

## Implement the confirmed proposal

1. Adapt the closest example. `reference/gladiator_health/` changes one field. `reference/arena_warden/` adds resources, registers them, and supplies localized text.
2. Reuse existing game behavior whenever it already satisfies part of the request.
3. Identify the smallest change that satisfies the confirmed proposal. Inspect additional code only when it affects that change.
4. Implement in the bound mod directory. Copy shared arrays or nested resources before changing them for one owner.
5. For persisted changes, trace the save and load paths. Preserve existing save IDs when extending a mod.
6. Run `validate_mod` on the mod directory. Fix reported issues and repeat until it passes.

## Test the mod headlessly

1. After validation, follow the [runner instructions](../../../tools/headless-test/README.md) on Apple Silicon macOS or Windows.
2. Use Node.js 22.19 or later. On Windows, exit Steam first.
3. Define the expected results for loading, the changed behavior, relevant boundaries, and an unaffected case.
4. Reuse existing examples, game entry points, and interfaces confirmed during implementation.
5. For team picker or battle tests, read the relevant functions in the [Arena Warden probe](../../../reference/headless/picker_check.gd).
6. Adapt the setup and game actions to the current mod. Replace the example's resources and assertions.
7. Identify the minimum game state needed to exercise the player's action.
8. Look up only the missing interfaces and their required inputs.
9. Use existing game functions to perform game actions and obtain valid game state.
10. Reuse a working interface before implementing equivalent logic. Inspect its implementation only when necessary to resolve unexpected behavior.

| Test | Reference function |
|---|---|
| Team picker and champion selection | `check_roster()` |
| Localized names and card descriptions | `check_localization()` |
| Battle setup, map initialization and unit placement | `check_combat()` |
| Movement, displacement and damage | `check_combat()` |
| Scroll targeting, casting, consumption and modifier effects | `check_combat()` |

11. Write the probe under `.preview/` in the mod directory. Exercise the game action the player would use.
12. Follow the runner's [probe output rules](../../../tools/headless-test/README.md#probe-output).
13. Run the probe as soon as it can check the expected behavior.
14. Run the command from the workspace root. By default, the game copy loads only the mod specified by `--mod-dir`.
15. For dependencies or compatibility tests, pass `--with-mod <mod_id>` once for each additional installed mod.

```sh
node tools/headless-test/run.mjs --mod-dir your_mods/my_mod --probe your_mods/my_mod/.preview/check.gd
```

16. For persisted content, use `--cold-probe` to check the same run and its restored effect in a fresh process.
17. If startup order matters, repeat with `--cold-runs` and compare the event order.
18. If the probe fails, read the log. Identify the failed assumption before investigating additional game code.
19. Check [documented discrepancies](../../../docs/traps.md) when the symptom matches. Correct the cause and rerun the probe.
20. Report observed values and log paths. Identify pending checks, including headless gameplay on unsupported platforms and visible input or layout.

## Install when requested

When the player requests installation into their game, follow `mod-installer`. Report isolated test results separately from observations in the player's installation.
