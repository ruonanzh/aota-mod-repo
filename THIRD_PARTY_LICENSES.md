# Third-party components

| Component | Bundled files | License and source |
|---|---|---|
| GDPatch 0.2.4 | The upstream Windows DLL and macOS arm64 library in `vendor/gdpatch/`. Their SHA-256 digests are in `mod-repo.json`. | MIT. See `vendor/gdpatch/LICENSE` and the [upstream release](https://github.com/GDPatch/GDPatch/releases/tag/v0.2.4). |
| smol-toml 1.9.1 | The CommonJS distribution in `vendor/smol-toml/` reads mod manifests. | BSD-3-Clause. See `vendor/smol-toml/LICENSE` and the [upstream project](https://github.com/squirrelchat/smol-toml). |

The sample scripts refer to resources in the player's installed game. Each mod ships only its own manifest and script.
