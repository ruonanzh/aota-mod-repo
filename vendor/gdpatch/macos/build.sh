#!/bin/sh
# Build the AOTA macOS variant from a clean upstream v0.2.4 checkout.
set -eu
if [ "$#" -ne 2 ]; then
    echo "Usage: build.sh UPSTREAM_CHECKOUT NEW_OUTPUT_DYLIB" >&2
    exit 2
fi
case "$(uname -sm)" in 'Darwin arm64') ;; *) echo "Apple Silicon macOS is required." >&2; exit 2;; esac
patch_file=$(cd "$(dirname "$0")" && pwd)/save-mode.patch
upstream=$(cd "$1" && pwd -P)
output=$(cd "$(dirname "$2")" && pwd -P)/$(basename "$2")
test ! -e "$output" && test ! -L "$output" || { echo "Output path already exists." >&2; exit 1; }
test "$(git -C "$upstream" rev-parse HEAD)" = 67f9d6e356cd0b1a1b54bf4cc1c2166512785030
# Use only files from the pinned commit, including Cargo.lock and rust-toolchain.toml.
build_dir=$(mktemp -d)
publish_dir=$(mktemp -d "$(dirname "$output")/.gdpatch-build.XXXXXX")
trap 'rm -rf "$build_dir" "$publish_dir"' EXIT
git -C "$upstream" archive --output="$build_dir/source.tar" HEAD
mkdir "$build_dir/source"
tar -xf "$build_dir/source.tar" -C "$build_dir/source"
cd "$build_dir/source"
git apply "$patch_file"
export CARGO_ENCODED_RUSTFLAGS="$(printf '%s\037%s' "--remap-path-prefix=$HOME=/build/home" "--remap-path-prefix=$PWD=/build/GDPatch")"
cargo build --locked --release --package gdpatch-loader --target aarch64-apple-darwin --target-dir "$PWD/target"
artifact=target/aarch64-apple-darwin/release/libgdpatch_loader.dylib
install_name_tool -id @rpath/libgdpatch_loader.dylib "$artifact"
codesign --force --sign - --timestamp=none "$artifact"
codesign --verify "$artifact"
cp "$artifact" "$publish_dir/loader"
/bin/link "$publish_dir/loader" "$output"
shasum -a 256 "$output"
