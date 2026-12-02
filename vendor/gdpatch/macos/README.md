# AOTA macOS build of GDPatch 0.2.4

The Apple Silicon build includes one source change to file creation. The vendor license and upstream version still apply. The Windows asset is the original release.

## Root cause

Darwin's `open$NOCANCEL` accepts a variadic creation mode. The caller passes a promoted `int` when `O_CREAT` is set. On Apple Silicon, fixed and variadic arguments use different calling conventions. Upstream GDPatch 0.2.4 declared both its replacement function and its call to Darwin with a fixed `mode_t`. Regular saves go through this path even when the mod list is empty.

The patch uses the actual variadic ABI at both ends. It reads and forwards the promoted mode only for a create call. The OS then applies the process umask. The patch leaves existing file permissions unchanged. Finish any other game or loader update before replacing the installed library.

[Upstream implementation](https://github.com/GDPatch/GDPatch/blob/67f9d6e356cd0b1a1b54bf4cc1c2166512785030/crates/filesilly/src/os/macos.rs) · [Darwin open wrapper](https://github.com/apple-oss-distributions/xnu/blob/main/libsyscall/wrappers/open-base.c) · [Apple arm64 calling convention](https://developer.apple.com/documentation/xcode/writing-arm64-code-for-apple-platforms)

## Rebuild and check

Use `build.sh` with a checkout at commit `67f9d6e356cd0b1a1b54bf4cc1c2166512785030` and a new output path. The script exports the pinned commit, applies `save-mode.patch`, builds with the upstream toolchain and Cargo lockfile, and ad-hoc signs the dylib. The tested binary was built on Apple Silicon with macOS SDK 27.0 and Rust `nightly-2026-08-01`. See `mod-repo.json` for the digest of the exact artifact tested in the game. Independent signed builds can have different digests. Run the file-mode and cold-continue checks before pinning another build.

Run `node --test scripts/test-macos-save-mode.mjs` from the AOTA repository. The native test uses a temporary directory and checks the requested permissions, two umasks and an ordinary read. The separate game acceptance exercised Save & Quit and Continue across two processes for a vanilla control and for the repaired loader with zero and three mods.
