#!/bin/bash
# Rebuilds resources/bin/darwin-arm64/ffmpeg, the program that puts a video together on the computer (AI video, DEC-103).
#
# It is built here under the LGPL (no --enable-gpl, no outside library): static, for Apple silicon, from macOS 12, with the system's own H.264 and
# AAC encoders. The source is the pinned release; its hash is checked before anything is built. The hash was computed from the archive whose PGP
# signature was good for FFmpeg's release key FCF986EA15E6E293A5644F10B4322F04D67658D8.
# Needs the Xcode command line tools.
# Usage: npm run make:ffmpeg
set -euo pipefail

VERSION=9.1
SHA256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
URL="https://ffmpeg.org/releases/ffmpeg-${VERSION}.tar.xz"
export MACOSX_DEPLOYMENT_TARGET=12.0

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/resources/bin/darwin-arm64/ffmpeg"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/ppd-ffmpeg.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

if [ "$(uname -s)" != "Darwin" ] || [ "$(uname -m)" != "arm64" ]; then
  echo "This builds the Apple silicon program and must run on such a Mac." >&2
  exit 1
fi

echo "Downloading FFmpeg ${VERSION}"
curl -fsSL -o "$WORK/ffmpeg.tar.xz" "$URL"
echo "${SHA256}  $WORK/ffmpeg.tar.xz" | shasum -a 256 -c -
tar -xJf "$WORK/ffmpeg.tar.xz" -C "$WORK"

cd "$WORK/ffmpeg-${VERSION}"
./configure --disable-autodetect --enable-videotoolbox --enable-audiotoolbox --enable-zlib \
  --disable-doc --disable-ffplay --disable-ffprobe --disable-debug --disable-network --disable-shared --enable-static \
  --extra-cflags=-mmacosx-version-min=12.0 --extra-ldflags=-mmacosx-version-min=12.0
make -j "$(sysctl -n hw.ncpu)" ffmpeg

mkdir -p "$(dirname "$OUT")"
cp ffmpeg "$OUT"
chmod 755 "$OUT"
# An Apple silicon Mac runs only signed code. This signature is ad hoc; the installed application is signed again as a whole (deploy-local.mjs).
codesign --force --sign - "$OUT"
cp COPYING.LGPLv2.1 "$ROOT/resources/bin/FFMPEG-LICENSE.txt"

# It must need nothing but the system, and must be the LGPL build.
if otool -L "$OUT" | tail -n +2 | grep -v -e '/System/Library/' -e '/usr/lib/' >/dev/null; then
  echo "The program links to a library outside the system:" >&2
  otool -L "$OUT" >&2
  exit 1
fi
otool -l "$OUT" | grep -A3 LC_BUILD_VERSION | grep -q 'minos 12.0' || { echo "The program was not built for macOS 12.0." >&2; exit 1; }
"$OUT" -hide_banner -L | grep -q 'GNU Lesser General Public' || { echo "This is not the LGPL build." >&2; exit 1; }
echo "Built $OUT ($(stat -f%z "$OUT") bytes)"
