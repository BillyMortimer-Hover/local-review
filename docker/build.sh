#!/usr/bin/env bash
# Build local-review for Linux inside the Docker toolchain (docker/run.sh).
#
# Usage: docker/build.sh [dev|release]
#
#   dev      (default) the working tree as it stands, uncommitted edits included, into
#            build/dev/local-review. Nothing is checked: this is the build to iterate on.
#
#   release  the committed HEAD only — exported with `git archive`, so edits in progress
#            never leak in — through the same checks CI runs, into
#            build/release/local-review. The binary is replaced by a rename only once
#            every check has passed, so a running copy keeps working and a failed build
#            leaves the previous release in place.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo"
mode="${1:-dev}"

case "$mode" in
dev)
  mkdir -p build/dev
  docker/run.sh bash -euc '
    bun install --cwd web --frozen-lockfile
    bun run --cwd web build
    go build -o build/dev/local-review .
  '
  echo "==> build/dev/local-review"
  ;;

release)
  if [[ -n "$(git status --porcelain)" ]]; then
    echo "note: the working tree has uncommitted changes; the release builds HEAD without them" >&2
  fi
  sha="$(git rev-parse --short HEAD)"
  version="$(git describe --tags --always HEAD 2>/dev/null || echo "$sha")"
  version="$version ($(git rev-parse --abbrev-ref HEAD))"

  mkdir -p build/release
  stage="$(mktemp -d "$repo/build/.release-XXXXXX")"
  trap 'rm -rf "$stage"' EXIT
  git archive HEAD | tar -x -C "$stage"

  echo "==> Building and checking $version"
  LR_SRC="$stage" docker/run.sh bash -euc '
    pkgs=$(go list ./... | grep -v /web/node_modules/)
    bun install --cwd web --frozen-lockfile
    echo "--> frontend tests";   bun run --cwd web test
    echo "--> frontend build";   bun run --cwd web build
    echo "--> frontend lint";    bun run --cwd web lint
    echo "--> font features";    bun scripts/fontfeatures.ts --check
    echo "--> react compiler";   bun scripts/compilercheck.ts --check
    echo "--> gofmt"
    unformatted=$(gofmt -l $(find . -name "*.go" -not -path "./web/node_modules/*"))
    if [ -n "$unformatted" ]; then echo "not gofmt-clean:"; echo "$unformatted"; exit 1; fi
    echo "--> go vet";           go vet $pkgs
    echo "--> go test";          go test -race $pkgs
    echo "--> go build"
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X \"main.version=$1\"" -o out/local-review .
  ' _ "$version"
  # Same directory, so the rename is atomic: a running instance keeps its old inode.
  cp "$stage/out/local-review" build/release/.local-review.new
  mv -f build/release/.local-review.new build/release/local-review
  echo "==> build/release/local-review: $(build/release/local-review -version)"
  ;;

*)
  echo "usage: $0 [dev|release]" >&2
  exit 2
  ;;
esac
