# Observed discrepancies

Each case records evidence from a specific build. A similar symptom in a new run suggests a hypothesis.
If evidence from the failed launch is missing, the cause remains unconfirmed. Missing evidence also leaves alternative causes open.

## An available Scroll disappears on restart

On Steam build `27047438`, the reward function drew a custom Scroll added in the mod's `_ready()`.
The save reader later reported an invalid Scroll ID. `RootScene._ready()` had rebuilt the registry used by `PlayerSpell`.
The mod registered the Scroll after the rebuild and before the main menu read the save. A cold launch then restored the same Scroll ID.

## A saved Upgrade disappears on some launches

On Steam build `27106769`, the initial Iron Wall Training mod registered its Upgrade when Arena Warden became available.
The player could claim the Upgrade. On a failed restart, the log showed the save read before the Upgrade registration.
The corrected mod registered the stable ID for save lookup first. It added the Upgrade to the champion's selection pool when Arena Warden became available.
Four cold launches restored the same run and 19 maximum health. The selection pool update occurred on either side of the save read.

In another report, successful Continue shows that the game read a save. The actual read path and run ID identify which save it restored.
Evidence for late registration includes the saved Upgrade ID and its lookup before registration in the failed launch.
Without that evidence, registration timing remains a hypothesis regardless of how often the symptom occurs.

## A Zodiac reward works but its codex entry is unreachable

On Steam build `27047438`, the reward screen offered the thirteenth Zodiac's Move and equipped it successfully.
The codex contained 13 Zodiac resources and 12 tab buttons. The new resource had index 12.
The reward and the codex used different entry points. The additional Zodiac needed a selectable tab.

## The original macOS loader creates an unreadable save

On Apple Silicon, Steam build `27047438`, the unmodified game created `player_run.save` with mode `0644`.
The upstream GDPatch 0.2.4 macOS loader created it with mode `0100` even with zero mods.
The corrected loader created new files with mode `0644`. Continue restored the same battle after a full restart.
Existing files retained their previous permissions. The observed `0644` mode describes this test. Other modes can allow the owner to read a save.
A permission diagnosis requires evidence that the game failed to read the actual save because access was denied.
Continue can succeed with another readable save. The run ID and actual read path distinguish those files.
