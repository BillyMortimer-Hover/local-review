#!/usr/bin/env bash
# Put this checkout's release build on your PATH:
#
#   ~/.local/bin/local-review -> build/release/local-review   (local-review <args>)
#   ~/.local/bin/review       -> build/release/review         (review <path> = local-review -root <path>)
#
# Both are symlinks into build/release, so a later `docker/build.sh release` is picked up
# with no reinstall, and nothing in the working tree is: the wrapper is copied there from
# scripts/review, so switching branches can't take it away.
# An existing symlink is replaced; a real file is left alone unless --replace is given,
# in which case it is deleted.
#
# Usage: scripts/install.sh [--replace] [bin-dir]     # bin-dir defaults to ~/.local/bin
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
replace=0
if [[ "${1:-}" == "--replace" ]]; then
  replace=1
  shift
fi
bindir="${1:-$HOME/.local/bin}"

if [[ ! -x "$repo/build/release/local-review" ]]; then
  echo "error: no release build yet; run docker/build.sh release first" >&2
  exit 1
fi
mkdir -p "$bindir"

link() { # link <target> <name>
  local dest="$bindir/$2"
  if [[ -e "$dest" && ! -L "$dest" ]]; then
    if [[ $replace -eq 0 ]]; then
      echo "error: $dest is a real file, not a link; rerun with --replace to delete it" >&2
      exit 1
    fi
    rm -f "$dest"
  fi
  ln -sfn "$1" "$dest"
  echo "$dest -> $1"
}

install -m 755 "$repo/scripts/review" "$repo/build/release/review"
link "$repo/build/release/local-review" local-review
link "$repo/build/release/review" review

case ":$PATH:" in
  *":$bindir:"*) ;;
  *) echo "note: $bindir is not on PATH in this shell" >&2 ;;
esac
