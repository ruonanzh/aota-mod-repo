# English writing standard for maintainers

Use this maintainer rulebook before changing AGENTS, docs, SKILL, tool metadata, or tool text.

## 1. Game terms

| Concept | Use |
|---|---|
| Game title | Attack of the Astrals |
| A playable character | champion |
| Approved 1200 by 1020 PNG returned in `raw` by `static_pose` | approved starting frame |
| The screen for choosing a team | team picker |
| Gladiator in English and Simplified Chinese | `Gladiator`, `角斗士` |
| Butcher in English and Simplified Chinese | `Butcher`, `屠户` |
| Loader | GDPatch |
| Manifest | `gdpatch_mod.toml` |
| Entry script | `data/gdpatch/mods/<mod_id>/mod.gd` |
| Player content directory | `your_mods/` |

Check localized names against the game. The English and Simplified Chinese names above come from the 1.0.9 resource and team-picker checks.

### Mod names and paths

| Term | Meaning | Example |
|---|---|---|
| mod directory name | The name immediately below `your_mods/`. Pass it as `name` to `create_mod_folder`. | `warden_ironwall_training` |
| mod directory | The workspace directory containing the mod sources. Pass its path as `modDir` to `validate_mod` and `install_mod`. | `your_mods/warden_ironwall_training` |
| mod ID | The top-level `id` in `gdpatch_mod.toml`. GDPatch uses it to identify the mod and locate its entry. | `warden_ironwall_training` |
| installation directory | The actual directory under the GDPatch `mods/` directory. Its name can differ from the mod ID. | `warden_ironwall_training_pimod` |
| display name | The human-readable title in the manifest's `[meta]` table, under `name`. | `Iron Wall Training` |

For new mods, use the mod directory name as the mod ID by default. Existing mods can use different values.
Write workspace paths as `your_mods/<mod_directory_name>/`. A bound mod directory is the mod directory associated with the current session.

## 2. Scope

Applies to AGENTS, README, SKILLs, prompts, documentation, authored reference guides, and tool text. Write these materials in English. Use the player's language for player replies and generated mod pages.

Code comments, quoted logs, build output, third-party licenses, and localized game data can keep their original language. Tool text still follows the ASCII rule. The inherited page editor retains its localized controls.

## 3. File roles

- `AGENTS.md` gives workspace boundaries and a directory map.
- `docs/game.md` records the loader, reference resources, and measured game behavior.
- `docs/traps.md` records confirmed differences between guidance and observed game behavior. Include the build, the observation, and the evidence that distinguishes the cause.
- SKILLs give triggers, inputs, procedures, and acceptance.
- `scripts/` holds maintainer rules and tests.

Keep each rule in one place. Link to the owning document from other files.

## 4. Language rules

1. Use one term for each concept.
2. Use one fact per sentence.
3. Use active voice and name the actor.
4. Put the condition before the action.
5. Keep steps at 20 words or fewer and descriptions at 25 words or fewer.
6. Use numbered steps for procedures.
7. Use full sentences instead of semicolons, arrows, or symbols.
8. Close enumerations.
9. Keep paths, identifiers, commands, and log text inside backticks.

| Concept | Use | Avoid |
|---|---|---|
| Repository root | workspace root | repo root |
| Directory | directory | folder |
| Check a path or prerequisite | check | verify |
| Validate a mod | `validate_mod` | lint |
| Copy a mod into the game | install | deploy |
| Delete a file | delete | remove |
| Write a path to state | record | save |

## 5. Tool text

1. Use English or ASCII. Quoted game text can keep its original encoding.
2. Use `PASS`, `WARN`, `FAIL`, or `PARTIAL` for business results.
3. Use `NEXT:` for a failure or partial result.
4. Keep procedures in SKILLs.
5. Throw a coded error for an invalid call or an internal error.
6. Keep output within the context limit and preserve the `NEXT:` line.

## 6. Checks

Run:

```sh
node scripts/check-doc-refs.mjs
node scripts/check-prompt-standard-en.mjs
```

Check terminology, sources, and document roles by hand.
