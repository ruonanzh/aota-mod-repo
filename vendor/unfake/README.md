# unfake portrait converter

The source and Cargo lockfile match the copy in `ruonanzh/probably-stolen-mod-repo` at commit `54bf2b5`.
That repository identifies upstream as `jenissimo/unfake.js`, version `v1.4.0`, commit `663686899e8394dfda25efd7f2a947f008c6f676`.

| File | Origin | SHA-256 |
| --- | --- | --- |
| `macos-arm64/unfake` | Local Apple Silicon release build. The binary declares macOS 11.0 as its minimum deployment target. | `ce5768200a969377ab240c6d9acc9b4a6e3031df1d2ee5c9dc211c1e628c2f0a` |
| `windows-x64/unfake.exe` | Windows x64 release built from the vendored source with Rust 1.96.1 and a statically linked CRT. | `fb37871115926b88f9cc12bacaba5cf8297aecd78ebd96071dc951b5c76b93f9` |

Windows x64 (PowerShell, from this directory)

```powershell
$env:RUSTFLAGS = "-C target-feature=+crt-static"
cargo build --locked --release --target x86_64-pc-windows-msvc -p unfake-cli
```

Rebuild for macOS from this directory with `cargo build --release --locked -p unfake-cli`. Rust 1.99.1 built the macOS binary.
The vendored unfake source has the MIT license in `LICENSE`. The linked imagequant 4.4.1 crate supplies the terms in `imagequant-COPYRIGHT`.
Image development tools stay in the workspace. Player mod packages contain the finished artwork.

See the [portrait converter](../../tools/art-portrait/README.md) for the AOTA canvas and palette inputs.
