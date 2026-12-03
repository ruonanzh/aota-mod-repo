---
name: mod-creator
description: 'Use when the player asks to make or change a mod. Covers requirement selection, game references, implementation, and validation.'
---

# Make a mod

**Goal**. Produce a mod that passes `validate_mod`.

## 1. Confirm the request

Get one clear sentence from the player. Identify the champion, gameplay behavior, language, and any assets.

## 2. Research the request

Read [the documentation index](../../../docs/INDEX.md). Open the entry that matches the task. Use game code, original resources, and observed behavior as the source when they differ from the guide.

Choose a working reference:

- Use `reference/gladiator_health/` for a change to an existing champion resource.
- Use `reference/butcher_health/` for a second independent champion health change.
- Use `reference/arena_warden/` to add a Champion with a custom Move and Scroll. Follow the example to register each resource before the game loads a saved run.

Read the chosen reference before implementation. Check any new resource path, field, and behavior before using it.

If no mod directory is bound, call `create_mod_folder` before the first write, including a proposal page or mod files. Reuse the bound directory. Use `mod-page` to discuss design choices with the player. Write mod files after the player confirms the proposal.

## 3. Read the game facts

Read [game facts](../../../docs/game.md) for the loader layout and known champion resources. For a combined mod, implement the requested changes in one mod directory and validate once.

## 4. Create the mod

Create the mod in `your_mods/<mod name>/`. Adapt the chosen reference when useful. When adapting a GDScript reference, change the manifest ID and the entry directory together.

## 5. Implement the behavior

For an existing champion, use the measured resource path and field. For a new champion based on an existing job, use a distinct ID and follow the reference for registration and team-picker selection.

## 6. Validate

Run `validate_mod modDir=your_mods/<mod name>`. Fix any reported issue and run it again. Require PASS before installation.

## Acceptance

- `validate_mod` returns PASS for the source layout.
- Installation, loading, and gameplay are checked during `mod-installer`.

## Failure map

Use [failure checks](../../../docs/traps.md) for missing runtime files, inactive mods, missing entries, or a champion that fails to appear.
