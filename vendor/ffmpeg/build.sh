#!/bin/bash
set -euo pipefail

if [[ $# -lt 2 || $# -gt 3 ]]; then
  echo "Usage: bash vendor/ffmpeg/build.sh macos-arm64|windows-x64 <output_directory> [cross_prefix]" >&2
  exit 2
fi

platform="$1"
case "$platform" in
  macos-arm64|windows-x64) ;;
  *) echo "Choose macos-arm64 or windows-x64." >&2; exit 2 ;;
esac

root="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$2"
output="$(cd "$2" && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/aota-ffmpeg-build.XXXXXXXX")"
trap 'rm -r -- "$work"' EXIT

check_source() {
  printf '%s  %s\n' "$1" "$2" | shasum -a 256 -c
}

ffmpeg_source="$root/source/ffmpeg-8.1.4.tar.xz"
check_source 8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac "$ffmpeg_source"
tar -xf "$ffmpeg_source" -C "$work"
jobs="${AOTA_FFMPEG_BUILD_JOBS:-8}"
flags=(
  --disable-everything --disable-autodetect --disable-doc --disable-debug
  --disable-network --disable-ffplay --disable-avdevice --disable-swresample
  --disable-x86asm --disable-gpl --disable-nonfree --enable-zlib --enable-small
  --enable-protocol=file,pipe --enable-demuxer=mov,apng,gif
  --enable-decoder=h264,apng,gif,png --enable-parser=h264,gif
  --enable-encoder=rawvideo,gif --enable-muxer=rawvideo,gif
  --enable-filter=select,scale,format,split,palettegen,paletteuse
)

suffix=""
if [[ "$platform" == windows-x64 ]]; then
  prefix="${3:-x86_64-w64-mingw32-}"
  zlib_source="$root/source/zlib-1.4.tar.xz"
  check_source 4f11c512053d7bab8d9e9b89bde3575add3e4c50a383b42ef6cb837035fc5a7c "$zlib_source"
  tar -xf "$zlib_source" -C "$work"
  zlib_dir="$work/zlib-1.4"
  make -C "$zlib_dir" -f win32/Makefile.gcc -j"$jobs" "PREFIX=$prefix" \
    CFLAGS="-Os -ffunction-sections -fdata-sections" libz.a
  flags+=(--target-os=mingw32 --arch=x86_64 --enable-cross-compile
    "--cross-prefix=$prefix" "--extra-cflags=-I$zlib_dir" "--extra-ldflags=-L$zlib_dir")
  suffix=".exe"
else
  export MACOSX_DEPLOYMENT_TARGET=11.0
  flags+=(--arch=arm64 --extra-cflags=-mmacosx-version-min=11.0 --extra-ldflags=-mmacosx-version-min=11.0)
fi

mkdir "$work/build"
cd "$work/build"
"$work/ffmpeg-8.1.4/configure" "${flags[@]}"
make -j"$jobs" "ffmpeg$suffix" "ffprobe$suffix"
cp -p "ffmpeg$suffix" "ffprobe$suffix" "$output/"
shasum -a 256 "$output/ffmpeg$suffix" "$output/ffprobe$suffix"
