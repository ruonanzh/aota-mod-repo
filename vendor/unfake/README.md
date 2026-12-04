# unfake portrait converter

The source and Cargo lockfile match the copy in `ruonanzh/probably-stolen-mod-repo` at commit `54bf2b5`.
That repository identifies upstream as `jenissimo/unfake.js`, version `v1.4.0`, commit `663686899e8394dfda25efd7f2a947f008c6f676`.

| File | Origin | SHA-256 |
| --- | --- | --- |
| `macos-arm64/unfake` | Local Apple Silicon release build. The binary declares macOS 11.0 as its minimum deployment target. | `ce5768200a969377ab240c6d9acc9b4a6e3031df1d2ee5c9dc211c1e628c2f0a` |
| `windows-x64/unfake.exe` | Unmodified Windows x64 binary from the same Probably Stolen commit. | `e0aac67f0b6b02a54a40e9790fe1d0e1839023a7610edfcb1194d2512eb80cab` |

Rebuild from this directory with `cargo build --release --locked -p unfake-cli`. Rust 1.99.1 built the macOS binary.
The vendored unfake source has the MIT license in `LICENSE`. The linked imagequant 4.4.1 crate supplies the terms in `imagequant-COPYRIGHT`.
Image development tools stay in the workspace. Player mod packages contain the finished artwork.

See the [portrait converter](../../tools/art-portrait/README.md) for the AOTA canvas and palette inputs.
