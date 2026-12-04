#!/bin/bash
# Rebuilds resources/bin/darwin-arm64/whisper-cli, the program that transcribes speech on the computer (Studio, DEC-103).
#
# whisper.cpp publishes no macOS program and Homebrew's needs the newest macOS, so it is built here: static (it needs only the system's
# frameworks), for Apple silicon, from macOS 12, with Metal. The source is the pinned release; its hash is checked before anything is built.
# Needs cmake (https://cmake.org; `pip install cmake` in a virtual environment is enough) and the Xcode command line tools.
# Usage: npm run make:whisper
set -euo pipefail

VERSION=1.9.6
SHA256=7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445
URL="https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v${VERSION}.tar.gz"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/resources/bin/darwin-arm64/whisper-cli"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/ppd-whisper.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

if [ "$(uname -s)" != "Darwin" ] || [ "$(uname -m)" != "arm64" ]; then
  echo "This builds the Apple silicon program and must run on such a Mac." >&2
  exit 1
fi
command -v cmake >/dev/null || { echo "cmake was not found. Install it (for example: python3 -m venv venv && venv/bin/pip install cmake) and put it on PATH." >&2; exit 1; }

echo "Downloading whisper.cpp ${VERSION}"
curl -fsSL -o "$WORK/whisper.tar.gz" "$URL"
echo "${SHA256}  $WORK/whisper.tar.gz" | shasum -a 256 -c -
tar -xzf "$WORK/whisper.tar.gz" -C "$WORK"

cmake -S "$WORK/whisper.cpp-${VERSION}" -B "$WORK/build" \
  -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_OSX_DEPLOYMENT_TARGET=12.0 \
  -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DGGML_NATIVE=OFF \
  -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DWHISPER_SDL2=OFF
cmake --build "$WORK/build" --target whisper-cli -j "$(sysctl -n hw.ncpu)"

mkdir -p "$(dirname "$OUT")"
cp "$WORK/build/bin/whisper-cli" "$OUT"
chmod 755 "$OUT"
# An Apple silicon Mac runs only signed code. This signature is ad hoc; the installed application is signed again as a whole (deploy-local.mjs).
codesign --force --sign - "$OUT"

# It must need nothing but the system: a library of this machine in the list would not be on the owner's.
if otool -L "$OUT" | tail -n +2 | grep -v -e '/System/Library/' -e '/usr/lib/' >/dev/null; then
  echo "The program links to a library outside the system:" >&2
  otool -L "$OUT" >&2
  exit 1
fi
otool -l "$OUT" | grep -A3 LC_BUILD_VERSION | grep -q 'minos 12.0' || { echo "The program was not built for macOS 12.0." >&2; exit 1; }
echo "Built $OUT ($(stat -f%z "$OUT") bytes)"
