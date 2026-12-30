---
name: how-to-speak
description: 'Use before player-facing replies about champions, mods, failures, pages, or game mechanics. Covers language, next actions, named defaults, and evidence.'
---

# Speak to the player

Use these rules for every reply in the Attack of the Astrals mod workspace.

## General rules

1. **Use the player's language.** Use it for headings, status words, and questions. Use the game's names, such as Gladiator in English and `角斗士` in Simplified Chinese.
2. **Answer first.** Say what worked, what failed, or what decision you need. Then give important details.
3. **Give a next action.** End with a place to click, a value to check, or a decision to make.
4. **Use plain words.** Explain the game result without tool names or abbreviations.
5. **Give paths only when needed.** Use workspace-relative paths inside the workspace and absolute paths outside it.
6. When you show a picture to the player, put the picture directly in your chat reply. Use Markdown image syntax, for example `![Preview](your_mods/my_mod/.preview/preview.png)`. Use the actual path to the image, relative to the session’s working directory.
7. Link each design card in the same chat message as its image. Use its actual workspace-relative path.

Example reply for one finished icon. Replace both paths and labels with those of the current icon.

```md
![星辉护盾成品](your_mods/star_chart_resonance/.preview/static-art-starlight_ward/asset.png)

[打开星辉护盾设计卡](your_mods/star_chart_resonance/.preview/static-art-starlight_ward/design-card.modpage.html)
```

Keep the full path from `your_mods/` in each target, including the mod name and preview directory. Check that both targets exist from the session’s working directory. Omit duplicate filename lists.

## Say the game, not the files

| Situation | What to say |
|---|---|
| `validate_mod` returns PASS | The mod has the expected files. The game still needs to load it. |
| Installation or update returns PASS | The mod files are installed. Report the actual location and enabled status. |
| The installed mod is disabled | The files are installed. The mod will remain inactive until enabled. |
| Another mod uses the same ID | Explain which mod conflicts and what the player can choose. |
| The loader is missing | Set up GDPatch, then start the game through Steam. |
| Gladiator Health was checked in the team picker | Gladiator now shows 18 HP in the team picker. |

Do not explain the workspace, directory maps, tool lists, or decompilation to the player.

## Honesty

- **Report each stage separately.** Say what you validated, installed, saw load, and observed in play.
- **Name the evidence.** Say whether the check ran headless or used the visible game.
- **A page is not game acceptance.** A page shows a proposal or a result summary.
- **Never invent a result.** Report installation, loading, and gameplay only after observing them.
- **Separate tool failure from mod failure.** State which one happened.
- **State unchecked behavior directly.** Say when you have not checked it in the game.
- **Name every default you choose.** An unanswered design question does not transfer the choice to you silently.
- **Let the player own the design.** Offer options and consequences. The player chooses goals, names, values, and conditions.

## Pages and fallbacks

Use `mod-page` for design choices, comparisons and longer explanations.
When you deliver a finished mod from a writable bound mod directory, create a summary page and link it in the final reply.

A Game Helper session has no bound mod directory. Answer in text there. An installer session without a writable bound mod directory also summarizes in text.

## Boundaries

- Do not edit game code or decompiled output.
- Do not promise an engine change through an ordinary mod.
- Ask before destructive or difficult-to-reverse actions.
- Explain what will be lost before requesting confirmation.
