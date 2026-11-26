#!/usr/bin/env bash
# Run a command inside the build toolchain (Go + Bun), with this checkout mounted at
# /src and the current directory mapped to the same place inside it. No command opens
# a shell.
#
# Usage: docker/run.sh [command...]
#   docker/run.sh                                   # interactive shell
#   docker/run.sh bun run --cwd web test            # frontend tests
#   docker/run.sh go test ./internal/...            # backend tests
#
# LR_SRC overrides the directory mounted at /src (docker/build.sh uses it to build an
# exported commit rather than the working tree).
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
src="${LR_SRC:-$repo}"
image="local-review-toolchain"

# Rebuilt only when docker/Dockerfile changes: the tag carries its hash.
tag="$(sha256sum "$repo/docker/Dockerfile" | cut -c1-12)"
if ! docker image inspect "$image:$tag" >/dev/null 2>&1; then
  echo "==> Building toolchain image $image:$tag" >&2
  docker build -q -t "$image:$tag" "$repo/docker" >/dev/null
fi

# Module, build and package caches live on the host so they survive the container.
cache="${XDG_CACHE_HOME:-$HOME/.cache}/local-review-docker"
mkdir -p "$cache"/{go-mod,go-build,bun,home}

# Keep the caller's subdirectory when it's inside the mounted tree.
workdir=/src
case "$PWD/" in
  "$src"/*) workdir="/src${PWD#"$src"}" ;;
esac

tty=()
[[ -t 0 && -t 1 ]] && tty=(-it)
[[ $# -eq 0 ]] && set -- bash

exec docker run --rm "${tty[@]}" \
  --user "$(id -u):$(id -g)" \
  -v "$src:/src" \
  -v "$cache/go-mod:/cache/go-mod" \
  -v "$cache/go-build:/cache/go-build" \
  -v "$cache/bun:/cache/bun" \
  -v "$cache/home:/tmp/home" \
  -e GOMODCACHE=/cache/go-mod \
  -e GOCACHE=/cache/go-build \
  -e BUN_INSTALL_CACHE_DIR=/cache/bun \
  -e GOFLAGS=-buildvcs=false \
  -w "$workdir" \
  "$image:$tag" "$@"
