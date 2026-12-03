# Failure checks

| Symptom | Check |
|---|---|
| The game path is unknown | Use `setup-workspace` to discover and record it. |
| The launcher or a runtime directory is missing | Read the result of `check_runtime` and follow its recovery instruction. |
| GDPatch reports no loaded mods | Check whether the expected copy exists under `mods/` and whether the game restarted after installation. |
| GDPatch finds mods but the expected behavior is missing | Check the mod's startup message and the exact champion resource in the running build. |
| A new champion is registered but cannot be selected | Check the button count and position in that role's team-picker column. |
| Validation passes but the game result differs | Check loading and behavior separately with `mod-installer`. |
| A run with Arena Warden fails to resume | Keep the mod installed and check whether the existing run file is readable. |

The original upstream macOS loader could create unreadable files even with zero mods. Run `check_runtime` to identify that build, then use `install_runtime` to upgrade it. The fix preserves the requested mode when creating new files. Existing saves keep their original permissions.

If an older save still fails, check its owner permissions before changing it. Keep Arena Warden installed when resuming a run that contains the champion.

If uninstall reports an installation conflict, review the installed files. The tool preserves unrecorded or changed files. An older inactive copy can be uninstalled using its workspace install record.
