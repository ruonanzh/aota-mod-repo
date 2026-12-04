# Third-party components

| Component | Bundled files | License and source |
|---|---|---|
| GDPatch 0.2.4 | The Windows DLL is the upstream v0.2.4 release. The Apple Silicon library is a local build with the save permission fix. See the [patch and build notes](vendor/gdpatch/macos/README.md). Digests are in `mod-repo.json`. | MIT. See `vendor/gdpatch/LICENSE` and the [upstream release](https://github.com/GDPatch/GDPatch/releases/tag/v0.2.4). |
| smol-toml 1.9.1 | The CommonJS distribution in `vendor/smol-toml/` reads mod manifests. | BSD-3-Clause. See `vendor/smol-toml/LICENSE` and the [upstream project](https://github.com/squirrelchat/smol-toml). |
| unfake CLI | Locked Rust sources and macOS arm64 and Windows x64 executables for portrait conversion. See the [build record](vendor/unfake/README.md). | MIT source. The binaries include imagequant 4.4.1. See `vendor/unfake/LICENSE` and `vendor/unfake/imagequant-COPYRIGHT`. |
| pi-subagents 0.78.0 | Project-local foreground subagents from Probably Stolen. See the [vendor notes](.pi/vendor/README.md). | MIT. The bundle includes acorn and yaml with their license files. |

The sample scripts refer to resources in the player's installed game. Each mod ships only its own manifest and script.
