#!/usr/bin/env bash
# Builds the Windows server's installer, WalkerFlix-Server-Setup.exe (beta): the same server and web app as
# the Docker image, with its own Node, ffmpeg, InfiniDysk and a WinSW service wrapper, packed by NSIS
# (windows/installer.nsi). Nothing has to be installed first.
#
# InfiniDysk can only be compiled on Windows (windows/infinidysk/build.sh), so its result is given in
# INFINIDYSK_DIR.
#
# Builds from a commit (`git archive`), never from uncommitted work. Runs on Linux with node/npm, git, curl,
# unzip, makensis and optionally ImageMagick for the icon; .github/workflows/windows-installer.yml does that,
# and tests the result on Windows.
#
# Usage:
#   scripts/build-windows-installer.sh [git-ref]
#   TEST_SETUPS=1 ...   also makes a newer one and a broken newer one in dist-windows/test/, to try updating with
set -euo pipefail

REF="${1:-HEAD}"

# Pinned downloads, verified by SHA-256 before use. Bump both together.
NODE_VERSION="24.24.0"
NODE_SHA256="97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
# WinSW .NET Framework 4.6.1 build: ~650 KB, and every supported Windows
# Server (2016+) ships .NET Framework 4.6+ in-box.
WINSW_VERSION="2.12.0"
WINSW_SHA256="b5066b7bbdfba1293e5d15cda3caaea88fbeab35bd5b38c41c913d492aadfc4f"
# A build with x264 and everything the server converts with. GPL v3: a separate program, sent with its licence.
FFMPEG_VERSION="9.1"
FFMPEG_SHA256="b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd"

IDYSK="$(cd "${INFINIDYSK_DIR:?the folder windows/infinidysk/build.sh made}" && pwd)"

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$REPO_DIR/dist-windows"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
SRC="$WORK/src"
STAGE="$WORK/stage"
DL="$WORK/dl"
mkdir -p "$SRC" "$STAGE/app" "$STAGE/node" "$STAGE/ffmpeg" "$STAGE/infinidysk" "$STAGE/update" "$DL" "$OUT_DIR"

if ! command -v makensis >/dev/null; then
  echo "makensis not found - install NSIS (apt install nsis)." >&2
  exit 1
fi

echo "== Exporting $REF from git =="
git -C "$REPO_DIR" archive --format=tar "$REF" | tar -x -C "$SRC"
VERSION="$(node -p "require('$SRC/server/package.json').version")"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Odd version: $VERSION" >&2; exit 1; }

echo "== Expo web export =="
(cd "$SRC" && npm ci --no-audit --no-fund && npx expo export -p web)

echo "== Backend build =="
(cd "$SRC/server" && npm ci --no-audit --no-fund && npm run build)
cp -r "$SRC/server/dist" "$STAGE/app/dist"
cp "$SRC/server/package.json" "$SRC/server/package-lock.json" "$STAGE/app/"
(cd "$STAGE/app" && npm ci --omit=dev --no-audit --no-fund)
# Production deps are installed here on Linux and shipped to Windows as-is,
# which is only safe while none of them carry a compiled native addon.
if find "$STAGE/app/node_modules" -name '*.node' | grep -q .; then
  echo "A production dependency ships a native .node addon - it can't be built on Linux for Windows:" >&2
  find "$STAGE/app/node_modules" -name '*.node' >&2
  exit 1
fi
cp -r "$SRC/dist" "$STAGE/app/public"

echo "== Fetching Node $NODE_VERSION, ffmpeg $FFMPEG_VERSION and WinSW $WINSW_VERSION =="
NODE_ZIP="node-v$NODE_VERSION-win-x64.zip"
curl -fsSL -o "$DL/$NODE_ZIP" "https://nodejs.org/dist/v$NODE_VERSION/$NODE_ZIP"
curl -fsSL -o "$DL/winsw.exe" "https://github.com/winsw/winsw/releases/download/v$WINSW_VERSION/WinSW.NET461.exe"
FFMPEG_DIR="ffmpeg-$FFMPEG_VERSION-essentials_build"
curl -fsSL -o "$DL/ffmpeg.zip" "https://github.com/GyanD/codexffmpeg/releases/download/$FFMPEG_VERSION/$FFMPEG_DIR.zip"
(cd "$DL" && printf '%s  %s\n' "$NODE_SHA256" "$NODE_ZIP" "$WINSW_SHA256" winsw.exe "$FFMPEG_SHA256" ffmpeg.zip | sha256sum -c --quiet)
unzip -q -j "$DL/$NODE_ZIP" "node-v$NODE_VERSION-win-x64/node.exe" "node-v$NODE_VERSION-win-x64/LICENSE" -d "$STAGE/node"
unzip -q -j "$DL/ffmpeg.zip" "$FFMPEG_DIR/bin/ffmpeg.exe" "$FFMPEG_DIR/bin/ffprobe.exe" "$FFMPEG_DIR/LICENSE" "$FFMPEG_DIR/README.txt" -d "$STAGE/ffmpeg"
cp "$SRC/windows/update.ps1" "$STAGE/update/"
cp "$DL/winsw.exe" "$STAGE/WalkerFlixService.exe"
cp "$SRC/LICENSE" "$STAGE/LICENSE"
cp "$IDYSK/infinidysk.exe" "$IDYSK/LICENSE" "$IDYSK/version.txt" "$SRC/windows/infinidysk/setup.js" "$STAGE/infinidysk/"
cp "$DL/winsw.exe" "$STAGE/infinidysk/WalkerFlixInfiniDysk.exe"

MAGICK="$(command -v magick || command -v convert || true)"
ICON=()
if [[ -n "$MAGICK" ]]; then
  "$MAGICK" "$SRC/assets/walkerflix-icon.png" -define icon:auto-resize=128,64,48,32,16 "$WORK/icon.ico"
  ICON=(-DICON="$WORK/icon.ico")
fi
# pack <version> <file> [more makensis options]
pack() {
  local version="$1" file="$2"
  shift 2
  makensis -V2 -WX -DVERSION="$version" -DSTAGE="$STAGE" -DOUTFILE="$file" "${ICON[@]}" "$@" "$SRC/windows/installer.nsi"
}

echo "== Building the installer for $VERSION =="
pack "$VERSION" "$OUT_DIR/WalkerFlix-Server-Setup.exe"
sha256sum "$OUT_DIR/WalkerFlix-Server-Setup.exe"

if [[ -n "${TEST_SETUPS:-}" ]]; then
  echo "== And the ones for testing updates =="
  mkdir -p "$OUT_DIR/test"
  sed -i 's/"version": "[^"]*"/"version": "99.0.0"/' "$STAGE/app/package.json"
  pack 99.0.0 "$OUT_DIR/test/newer.exe" -DQUICK
  sed -i 's/"version": "[^"]*"/"version": "99.0.1"/' "$STAGE/app/package.json"
  echo 'throw new Error("broken on purpose");' > "$STAGE/app/dist/index.js"
  pack 99.0.1 "$OUT_DIR/test/broken.exe" -DQUICK
fi
