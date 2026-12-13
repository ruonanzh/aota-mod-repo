# Astral Trio 0.5.0 network test baseline

The tests ran on Apple Silicon macOS on December 13, 2026. They used mod commit
`a0b04fef644199832cd79c0306acb8dee5d11416` and game build `27278676`.
The three local game instances used offline Steam, separate save directories,
automated input, and accelerated animations. The full run used seed `12345`.
The party included Templar, Druid, and Architect. The 2P Druid led the party.

| Test | Observed result in 0.5.0 |
| --- | --- |
| Full campaign | Victory after 10 battles, with 816 XP. |
| Synchronization | All three games produced matching execution digests for 315 commands, including 55 camp updates. |
| Native Scroll controls | 30 previews, 26 casts, and 4 cancellations. Repeated clicks cast the Scroll once. The host rejected requests from an inactive player or for the wrong slot. |
| Layout | No layout issues within the checks performed across 46,614 frames. |
| Saves | The host gained one history entry and unlocked Bastion and Butcher. All six guest save files had matching hashes and modification times before the run, after it, and after a full restart. |
| Simulated network delay and loss | The separate test added 40–48 ms of delay in each direction and dropped 30 of 583 packets. Command digests matched for all participating seats. The host and 2P completed 18 commands. The host took over 3P after that guest left. |
| Repository tests | All 233 passed. |

Windows, physical controllers, and public Playit sessions remain untested in this baseline.

## Test archive

The original files are in a local temporary directory whose name begins with `astral-trio-qa-0.5.0-`.

- `Astral-Trio.html` is the report with 242 in-game screenshots.
- `Astral-Trio-screens.zip` contains the screenshots, an index, and `checks.json`. The JSON records the command digests, save snapshots, and the delay and packet loss test traces.
- `Verification.zip` contains the game logs from the full campaign and the network test, the repository test log, and copies of the scripts used for the report.

Run `shasum -a 256 -c SHA256SUMS` in the archive directory to verify these hashes.

```text
976fad2b99bdc396b07c90b8c747b0d967d46aab6443a9f032dcd7dbfcde8bc5  Astral-Trio.html
b4d78e3cb9fde8af29b4764c43d490c89a7cf5153083019bca4e121a584d990c  Astral-Trio-screens.zip
ee30cdd95baf2755337defa1f8d26f5408622f4ce88197d17f7daee780f52bd3  Verification.zip
```
