# Attack of the Astrals mod workspace

This repository is the Attack of the Astrals mod workspace for Mod Agent in Pi Desktop. Its skills and tools help Mod Agent create, test, and install mods.

For new assets, Mod Agent uses Ark. Seedream 5.5 generates the artwork. Battle videos use Seedance 2.6 Flash for pay-as-you-go billing and Seedance 2.5 Flash for Agent Plan.

## Multiplayer testing

Use the [Astral Trio network test guide](reference/astral_trio/README.md#network-acceptance) for local three-instance checks and a full session over Playit.

## Acknowledgements

A big thank-you to the GDPatch team and contributors. Their open-source Godot mod loader makes it possible for this workspace to load mods into Attack of the Astrals.

[GDPatch on GitHub](https://github.com/GDPatch/GDPatch) · [GDPatch documentation](https://gdpatch.dev/)

Thank you to the unfake.js team and contributors for building the pixel art tools we use to downscale portraits, icons, and battle sprites. [unfake.js on GitHub](https://github.com/jenissimo/unfake.js)

## Art showcase

### Lampkeeper

Lampkeeper's game portrait is 172 by 212 pixels. The three battle clips were recorded in the game window. Each clip plays eight frames at 8 FPS. The release signal fires on frame 5.

<p align="center">
  <strong>Champion portrait</strong><br>
  <img src="scripts/acceptance/lampkeeper-8fps/portrait.png" width="172" alt="Lampkeeper's pixel-art portrait">
</p>

<p align="center">
  <strong>Idle</strong><br>
  <img src="scripts/acceptance/lampkeeper-8fps/idle-in-game.gif" width="480" alt="Lampkeeper's idle animation in game">
</p>

<p align="center">
  <strong>Cast</strong><br>
  <img src="scripts/acceptance/lampkeeper-8fps/cast-in-game.gif" width="480" alt="Lampkeeper's cast animation in game">
</p>

<p align="center">
  <strong>Release</strong><br>
  <img src="scripts/acceptance/lampkeeper-8fps/release-in-game.gif" width="480" alt="Lampkeeper's shield bash in game, with the release signal marked on frame 5">
</p>

## Workspace guide

See the [workspace instructions](AGENTS.md) and [game documentation](docs/INDEX.md) for details.
