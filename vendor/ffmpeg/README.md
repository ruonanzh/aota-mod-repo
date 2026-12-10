# FFmpeg tools for battle videos

The workspace bundles FFmpeg and ffprobe for Apple Silicon macOS and Windows x64.
The battle video tool uses these programs to inspect MP4 files, extract frames, and create GIF previews.

| Platform | FFmpeg bytes | ffprobe bytes | Checksums |
| --- | ---: | ---: | --- |
| Apple Silicon macOS | 2,381,176 | 2,203,032 | [macOS SHA-256](macos-arm64/checksums.json) |
| Windows x64 | 2,513,408 | 2,335,232 | [Windows SHA-256](windows-x64/checksums.json) |

The four executables and the two source archives total 21.49 MiB.
The tool checks both binaries before it runs them.
It checks system locations if it cannot use the bundled pair.
The installed game mod uses the finished animation assets.

## Source and licenses

- [FFmpeg 8.1.4 corresponding source](source/ffmpeg-8.1.4.tar.xz) and [LGPL 2.1 text](licenses/FFmpeg-LGPL-2.1.txt). See the [FFmpeg project](https://ffmpeg.org/) and its [license notes](https://ffmpeg.org/legal.html).
- [zlib 1.4 corresponding source](source/zlib-1.4.tar.xz) and [zlib license](licenses/zlib.txt). The Windows builds statically link zlib.
- Both builds use the default LGPL configuration with GPL and nonfree options disabled. The source archives are unmodified.

## Rebuild

The [build script](build.sh) records the configure options and verifies the source archive hashes.
The macOS build used Apple Clang 21.0.0 and the macOS 27.0 SDK. Its minimum deployment target is macOS 11.0.
The Windows build used [llvm-mingw 20261202 UCRT](https://github.com/mstorsjo/llvm-mingw/releases/tag/20261202).

```sh
bash vendor/ffmpeg/build.sh macos-arm64 /tmp/aota-ffmpeg-mac
bash vendor/ffmpeg/build.sh windows-x64 /tmp/aota-ffmpeg-win /path/to/llvm-mingw/bin/x86_64-w64-mingw32-
```

The script writes the rebuilt binaries and prints their SHA-256 hashes.
After replacing a bundled pair, record its new hashes and file sizes.

## Verify

```sh
node --test scripts/test-battle-video-decoder.mjs scripts/test-battle-video-tool.mjs
```

On each platform, process an existing battle video through `generate_2d_asset` with `action=process` and `type=battle_video`.
Confirm that the tool runs the bundled pair with system FFmpeg absent.
Check for eight output frames and a one-second GIF.
