---
name: mod-creator
description: 'Use when the player asks to create or change an AOTA mod. Inspect the game, implement the change, validate it, and test it.'
---

# Make a mod

## Research the request

1. Identify what the player will do, what should change, and who should receive the effect.
2. Read [the documentation index](../../../docs/INDEX.md). Open the entry matching the request. Prefer game code, original resources, and current behavior when they differ from the guide.
3. For an original resource, use the recorded installation. If its path is missing, follow `setup-workspace`.
4. If the player's term is localized or ambiguous, use `inspect_game_code` to find its English `msgid`. Compare the catalog context. If needed, search one distinctive word. For mod-created names, first read the matching reference or bound mod source.
5. If you know the original resource path, read it directly. Otherwise, search its English name and follow the returned resource and script references.
6. Search a distinctive field or function to find its callers. Check the owner, eligibility, and effect. For saved content, find the ID lookup at load time. If a field is missing, inspect the script and its base class. Record the pack fingerprint and relevant paths or functions.
7. For a research-only request, answer in the player's language and stop here.

For example, a player asks which Champion receives the Guard Scroll. Use the matching calls below with `inspect_game_code`.

| Question | Arguments |
|---|---|
| What English name matches the displayed Chinese text? | `{"action":"translate","locale":"zh","query":"守护"}` |
| Where does the game define Guard? | `{"action":"search","query":"guard"}` |
| Which script implements the Scroll? | `{"action":"read","path":"res://content/champions/bastion/spells/guard/guard.tres"}` |
| How does Guard choose eligible Champions? | `{"action":"read","path":"res://content/champions/bastion/spells/guard/Spell_Guard.gd","query":"func _set_spell_impacts"}` |
| How many eligible Champions receive the effect? | `{"action":"read","path":"res://content/champions/bastion/spells/guard/Spell_Guard.gd","query":"func _execute_spell_logic"}` |

## Make and validate the change

1. Choose the closest example. `reference/gladiator_health/` changes one field. `reference/arena_warden/` adds resources, registers them, and supplies localized text.
2. If no mod directory is bound, call `create_mod_folder` before the first write. Reuse an existing binding.
3. Use `mod-page` for the proposal. Wait for the player's confirmation before writing mod files.
4. Implement in the bound mod directory. Copy shared arrays or nested resources before changing them for one owner. Preserve existing save IDs when extending a mod.
5. Run `validate_mod` on the mod directory. Fix reported issues and repeat until it passes.

## Test the mod headlessly

1. On Apple Silicon macOS, use the [runner instructions and probe examples](../../../tools/headless-test/README.md) after validation. Write the probe under `.preview/` in the mod directory.
2. Exercise the game action the player would use. Check loading, the changed behavior, and an unaffected case.
3. Run the command from the workspace root. Supply required dependencies with `--with-mod <mod_id>`.

```sh
node tools/headless-test/run.mjs --mod-dir your_mods/my_mod --probe your_mods/my_mod/.preview/check.gd
```

4. For persisted content, use `--cold-probe` to check the same run and its restored effect in a fresh process. If startup order matters, repeat with `--cold-runs` and compare the event order.
5. If the probe fails, read its log, correct the cause, and rerun it. Check [documented discrepancies](../../../docs/traps.md) when the symptom matches.
6. Report observed values and log paths. Identify checks that remain pending, including headless gameplay on unsupported platforms and visible input or layout.

## Install when requested

When the player requests installation into their game, follow `mod-installer`. Report isolated test results separately from observations in the player's installation.
