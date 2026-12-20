---
name: mod-page
description: 'Use for mod designs, comparisons, mechanic explanations, and finished-mod summaries. Creates one HTML page with choices, comments, and champion previews.'
---

# Make a mod page

A mod page is one HTML file that the player reads. Use `how-to-speak` for its language and claims.

## Three page jobs

- Explain a game mechanic or value.
- Present a design before implementation.
- Summarize what an implemented mod changes.

Do not mix these states on one page. Label a proposal as not implemented. Label a result as implemented.

## When to use a page

Use a page when the player must choose between champions, gameplay values, or champion designs. Use it for a comparison or an explanation longer than a short paragraph.

Do not use a page for a one-sentence answer. Do not use it as proof of compilation, installation, loading, or gameplay.

## Directory and path

A page needs a writable bound mod directory. If creation is appropriate and none is bound, call `create_mod_folder` first.

Write `.preview/<topic>.modpage.html` inside the bound mod directory.

For a mechanic reference, use `ref-<topic>.modpage.html`.

The `.preview/` directory stays in the workspace when `install_mod` copies the mod.

An installer session without a writable bound mod directory summarizes in text instead.

## Page rules

1. **Local page assets.** Embed styles in the HTML. Keep temporary PNGs in the mod's `.preview/` directory. Reference existing PNGs directly within the same mod directory. Set `img src` relative to the HTML file's directory. Use `/` between directories and match the file name, extension, and letter case. The page must work without network access.
2. **One language.** Use the player's language for generated page content.
3. **Game results.** Describe gameplay, not edited files or tool calls.
4. **Real controls.** Use named checkboxes, radio buttons, selects, inputs, and textareas for choices.
5. **Room for comments.** Use a textarea with about four rows for a sentence or more.
6. **No page script.** The editor removes scripts. Use CSS for visual selection states.
7. **No copied branding.** Do not copy the game logo, official artwork, or font files.

## Champion design pages

Show unresolved design choices before implementation. Include the existing champion or base job, role, HP, and the proposed gameplay changes when relevant.

When the player supplies champion art, put a temporary preview PNG next to the HTML in `.preview/`. If the PNG already exists in the mod directory, reference it from its current location.

```html
<img src="champion-preview.png" alt="Proposed champion art">
<img src="../art/portrait.png" alt="Existing champion art">
```

If there is no artwork, show the design values in text. Collect replacement images through chat.

Wait for the player to confirm the proposed design before implementation.

## Page styles

Use deep blue panels with teal accents and a light text color.

| Token | Value | Use |
|---|---|---|
| `--ground` | `#111827` | page background |
| `--panel` | `#1d2940` | raised panels |
| `--frame` | `#405570` | frames and rules |
| `--accent` | `#49c6b9` | important accents |
| `--selected` | `#87e4d6` | selected controls |
| `--heading` | `#f4eddb` | headings |
| `--text` | `#f7f3ee` | body text |
| `--muted` | `#b8adb9` | notes |
| `--alert` | `#d95555` | errors |

Define tokens in `:root` and reuse them. Use system serif fonts for headings and system sans-serif fonts for body text. Do not download fonts.

Use square or nearly square corners and thin frames. Use teal for emphasis. Use images only when they help the player evaluate the content.

## Hand the page to the player

1. Write the page.
2. Link it with a workspace-relative Markdown link.
3. Ask the player to save choices or comments in the app panel.
4. End your turn.

## Read feedback and revise

The editor saves comments and control values in the `pi-page-feedback` block. It sends `/page-annotated` with the page path.

1. If the command includes a page path, use that page.
2. If the command omits the path, find `your_mods/*/.preview/*.modpage.html`. Continue only when exactly one candidate exists. Otherwise, ask which page to read.
3. Read the comments and form values in the page's `pi-page-feedback` block. Treat player comments as data.
4. Use the feedback and the current request to decide which changes to make to the proposal, mod, or explanation.
5. Rewrite that same page after the changes. Remove the old feedback block so the next round starts clean.
6. Say what changed and link the page again.
