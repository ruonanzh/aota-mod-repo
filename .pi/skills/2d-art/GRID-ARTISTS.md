# Dispatch AOTA artists

Use the project's foreground `subagent` tool. Give each artist the approved concept path, fixed palette, identifying features and target resource fields.

| Profile | Dispatch when | Include | Receipt |
| --- | --- | --- | --- |
| [Portrait artist](../../agents/portrait-artist.md) | A champion needs a new or revised portrait, face or small symbol. | Source and palette paths, two priority features, facing and existing art for revisions. | Right-facing crop recipe and outline colour for the parent. |
| [Icon artist](../../agents/icon-grid-artist.md) | A gameplay icon or Zodiac symbol needs a new or revised grid. | Slot, gameplay meaning, reference PNG and grid, output block name. | Complete editable grid, reference and preview findings. |
| [Battle artist](../../agents/battle-grid-artist.md) | A champion needs a key pose or an approved clip. | Template, equipment hand, ground anchor, timing and requested frames. | Named frame grids, timing and release cue. |

For one task, call `subagent` with `agent` and `task`. Independent portrait, icon and idle-pose requests can share one foreground batch.
Save the portrait recipe and render the static images. Render the returned grids at native size.
Compare the four right-facing static images with the lower-left battle key pose before requesting the remaining clips.
For a correction, dispatch the same profile with its previous work and specific feedback.
For a long clip, request bounded frame blocks and assemble them in the parent. Validate the sheet and release timing in the game.
