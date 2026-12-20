---
name: mod-creator
description: 'Use when the player asks to create or change an AOTA mod. Inspect the game, implement the change, validate it, and test it.'
---

# Make a mod

## Start with the request

Use existing game art to implement and test gameplay by default. Create new art only when the player explicitly requests it.

1. Read [the documentation index](../../../docs/INDEX.md) and open the entry matching the request. Prefer game code, original resources, and current behavior when they differ from the guide.
2. For a research-only question, use the lookup steps below. Answer in the player's language and stop. For a reported failure, distinguish the documented case from the player's run. State which cause remains unconfirmed and what evidence would distinguish it.
3. For a mod request, identify the target, the change, and the result the player can observe. Use the closest reference. Before confirmation, use `inspect_game_code` to resolve facts that affect the proposal.
4. As soon as those facts are established, present the proposal. If needed, bind a directory with `create_mod_folder` before the first write. Use the Page rules in `mod-page` to write the proposal under `.preview/`. Skip the maintainer directory `scripts/` during mod sessions.
5. Show the page to the player and end the turn. The proposal page is the only file to write before confirmation. After the player confirms the proposal, implement the change. Then write and run the headless probe.

## Look up an open question

1. Use the recorded installation. If its path is missing, follow `setup-workspace`.
2. For a localized or ambiguous term, use `inspect_game_code` to find its English `msgid` and catalog context. For a mod-created name, read its reference or bound source.
3. Read a known resource path directly. Otherwise, search its English name. For a missing field, follow the resource's script and base class.
4. Use search with path and query to find code in a known script. Omit path to search the entire game pack. Use context to inspect surrounding lines.
5. Use read with path, offset and limit to inspect a range of script lines. Use the source line number as offset. For resources and scenes, use read with query to filter fields.
6. If ownership or behavior remains unclear, inspect the caller and the relevant conditions. Record the pack fingerprint and relevant paths.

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
2. Implement in the bound mod directory. Copy shared arrays or nested resources before changing them for one owner. For persisted changes, trace the save and load paths. Preserve existing save IDs when extending a mod.
3. Run `validate_mod` on the mod directory. Fix reported issues and repeat until it passes.

## Test the mod headlessly

1. After validation, follow the [runner instructions](../../../tools/headless-test/README.md) on Apple Silicon macOS or Windows. Use Node.js 22.19 or later. On Windows, exit Steam first. Write the probe under `.preview/` in the mod directory.
2. Exercise the game action the player would use. Check loading, the changed behavior, and an unaffected case.
3. Run the command from the workspace root. By default, the game copy loads only the mod specified by `--mod-dir`. For dependencies or compatibility tests, pass `--with-mod <mod_id>` once for each additional installed mod you want to load.

```sh
node tools/headless-test/run.mjs --mod-dir your_mods/my_mod --probe your_mods/my_mod/.preview/check.gd
```

4. For persisted content, use `--cold-probe` to check the same run and its restored effect in a fresh process. If startup order matters, repeat with `--cold-runs` and compare the event order.
5. If the probe fails, read its log, correct the cause, and rerun it. Check [documented discrepancies](../../../docs/traps.md) when the symptom matches.
6. Report observed values and log paths. Identify checks that remain pending, including headless gameplay on unsupported platforms and visible input or layout.

## Install when requested

When the player requests installation into their game, follow `mod-installer`. Report isolated test results separately from observations in the player's installation.
