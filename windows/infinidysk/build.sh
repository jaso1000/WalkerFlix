#!/usr/bin/env bash
# Builds InfiniDysk (https://github.com/infinidysk/infinidysk, MIT) for Windows, which it isn't made for: the
# engine and its web page, without the mounted drive. Runs in Git Bash on Windows with Rust and Node.
#
#   winix/          stands in for the few Unix calls it makes (Rust's std::os::unix and the nix crate)
#   windows.patch   what else has to differ
#   usenet.rs       a pretend Usenet, for ../dysk.mjs to test with
#
# For a new version: change TAG and COMMIT, run this, and fix whatever no longer applies.
#
# Usage: build.sh <folder to build in> <folder for the result>
set -euo pipefail

TAG="v2.4.0"
COMMIT="4ffb47220adff55c56749b76a835c1319e752e76"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$1" "$2"
SRC="$(cd "$1" && pwd)"
OUT="$(cd "$2" && pwd)"

echo "== InfiniDysk $TAG =="
cd "$SRC"
git init -q .
git config core.autocrlf false
git fetch -q --depth 1 https://github.com/infinidysk/infinidysk.git "refs/tags/$TAG"
[[ "$(git rev-parse 'FETCH_HEAD^{commit}')" == "$COMMIT" ]] || { echo "$TAG isn't the commit it was" >&2; exit 1; }
git checkout -q -f "$COMMIT"
grep -rlE 'std::os::(unix|fd)' crates/{infinidysk,import,nntp,stream}/src | xargs sed -i 's/std::os::unix/nix::unix/g; s/std::os::fd/nix::unix::fd/g'
cp -r "$HERE/winix" crates/winix
mkdir -p crates/testkit/examples
cp "$HERE/usenet.rs" crates/testkit/examples/
git apply --whitespace=nowarn "$HERE/windows.patch"

echo "== Its web page =="
(cd ui && npm ci --no-audit --no-fund && npm run build)

# INFINIDYSK_COMMIT is left unset, so it never tries to replace itself with one of its own (Linux) releases.
echo "== Compiling =="
cargo build --release --locked -p infinidysk
cargo build --release --locked -p infinidysk-testkit --example usenet

cp target/release/infinidysk.exe LICENSE Cargo.lock "$OUT/"
cp ui/package-lock.json "$OUT/ui-package-lock.json"
cp target/release/examples/usenet.exe "$OUT/"
echo "$TAG" > "$OUT/version.txt"
