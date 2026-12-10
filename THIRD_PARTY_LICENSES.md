# Third-party components

| Component | Bundled files | License and source |
|---|---|---|
| GDPatch 0.2.4 | The Windows DLL is the upstream v0.2.4 release. The Apple Silicon library is a local build with the save permission fix. See the [patch and build notes](vendor/gdpatch/macos/README.md). Digests are in `mod-repo.json`. | MIT. See `vendor/gdpatch/LICENSE` and the [upstream release](https://github.com/GDPatch/GDPatch/releases/tag/v0.2.4). |
| smol-toml 1.9.1 | The CommonJS distribution in `vendor/smol-toml/` reads mod manifests. | BSD-3-Clause. See `vendor/smol-toml/LICENSE` and the [upstream project](https://github.com/squirrelchat/smol-toml). |
| unfake CLI | Locked Rust sources and macOS arm64 and Windows x64 executables for portrait conversion. See the [build record](vendor/unfake/README.md). | MIT source. The binaries include imagequant 4.4.1. See `vendor/unfake/LICENSE` and `vendor/unfake/imagequant-COPYRIGHT`. |
| FFmpeg 8.1.4 | The bundled FFmpeg and ffprobe executables inspect MP4 files, extract battle frames, and create GIF previews. | LGPL-2.1-or-later. See the [source, notices, and build record](vendor/ffmpeg/README.md). |
| zlib 1.4 | The Windows FFmpeg tools include zlib for PNG and APNG decoding. | Zlib license. See the [source and license](vendor/ffmpeg/README.md). |

The sample scripts refer to resources in the player's installed game. Each mod ships only its own manifest and script.
