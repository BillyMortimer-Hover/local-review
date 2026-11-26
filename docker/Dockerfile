# The toolchain local-review builds with: Go (go.mod's version) plus Bun (the version
# web/bun.lock was written by), the same pair CI installs. The source is never copied
# in — docker/run.sh bind-mounts the checkout — so the image only changes when a tool
# version does.
FROM oven/bun:1.4.0 AS bun

FROM golang:1.26.3-bookworm
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx
# The scripts run as the host user, whose uid has no passwd entry or home in here.
ENV HOME=/tmp/home
WORKDIR /src
