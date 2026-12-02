# Failure checks

| Symptom | Check |
|---|---|
| The game path is unknown | Use `setup-workspace` to discover and record it. |
| The launcher or a runtime directory is missing | Read the result of `check_runtime` and follow its recovery instruction. |
| GDPatch reports no loaded mods | Check whether the mod is in `mods/` and whether it has a `gdpatch_disabled` marker. |
| GDPatch finds mods but the expected behavior is missing | Check the mod's startup message and the exact champion resource in the running build. |
| A new champion is registered but cannot be selected | Check the button count and position in that role's team-picker column. |
| Validation passes but the game result differs | Check loading and behavior separately with `mod-installer`. |
| A run with Arena Warden fails to resume | Keep the mod enabled and check whether the existing run file is readable. |

On build `27047438`, a new macOS run saved without GDPatch had mode `0644`. The same test with GDPatch 0.2.4 and zero mods produced mode `0100`. The player could read the first file only. The problem also occurred with individual sample mods. Use disposable saves while this issue remains open.

The game restored `ARENA_WARDEN_JOB` after the owner read permission was restored on an isolated save. Keep the mod enabled when resuming a run that contains the champion.

The app checks the active mod directory for its installation indicator. A mod moved to `disabled/` can appear uninstalled there. The installer checks both directories.
