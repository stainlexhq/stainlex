# The image for `stainlex monitor daemon` (F48, release 0.1 R4), published as ghcr.io/stainlexhq/stainlex-monitor.
#
# It is built from the packed npm tarball, the exact file being released, never from a source checkout. The build
# context is this directory, docker/monitor/, and it must hold that tarball under the name `stainlex-cli.tgz`. The
# release workflow's image job copies the packed tarball here before it builds. To build by hand from the
# repository root:
#
#   pnpm pack:cli
#   cp apps/cli/release/stainlex-cli-*.tgz docker/monitor/stainlex-cli.tgz
#   docker build --platform linux/amd64 \
#     --build-arg VERSION=<version> --build-arg REVISION="$(git rev-parse HEAD)" \
#     -t stainlex-monitor docker/monitor
#
# `pnpm pack:cli` clears the old tarballs from apps/cli/release/ first, so the glob names one file. The copy is
# git-ignored (docker/monitor/*.tgz). Only the two files named below (the tarball and healthcheck.mjs) are taken
# from the context, so no .dockerignore is needed and nothing else in this directory reaches the image.
#
# No secret is baked in: the Slack webhook and the API tokens reach the container only as environment variables at
# run time (see compose.example.yml). `npm ci` reads no .npmrc and needs no token.
#
# Every stage is pinned to linux/amd64 (R-12): the Deno pins (deno-pins.constant.ts in @stainlex/monitor) have no
# arm64 Linux build, so an arm64 image would fail every scripted check. Apple silicon runs it under emulation.

# Both stages use the same base, pinned by its version tag and by the digest of its multi-arch image index (from
# `docker buildx imagetools inspect node:24.22.2-bookworm-slim`), so a re-pushed tag cannot change the image.

# --- Seed: download the pinned Deno and cache the script libraries -------------------------------------------------
# `stainlex monitor setup` downloads the pinned Deno, checks its SHA-256 against the pins and runs `deno cache` over
# the script libraries (D-11), so the image needs no second Deno pin and no hand-written download. Everything it
# writes goes under STAINLEX_CACHE_DIR, which the runtime stage copies whole. The build uses the network in three
# places: this setup (GitHub for Deno, the npm registry for the script libraries) and each stage's `npm ci` (the
# npm registry for the CLI's dependencies). The running container fetches nothing to set Deno up.
#
# How the CLI is installed, in both stages. The tarball is unpacked into /opt/stainlex/cli and `npm ci` runs there,
# so the package's npm-shrinkwrap.json is the root lockfile, which `npm ci` installs exactly: every dependency at the
# version and integrity the release was tested with. `npm install [-g] <tarball>` would not do that: npm honours a
# dependency's shrinkwrap only when the registry marks the version as having one, which a local tarball never is,
# so it re-resolves the whole tree. --omit=dev installs no dev dependency; --ignore-scripts runs no install script,
# from the package or its dependencies. The tarball is bind-mounted for the one RUN rather than copied, so it leaves
# no layer behind. `stainlex` reaches the PATH through a symlink to the package's bin (dist/stainlex.mjs), made
# executable here because only an npm install sets a bin's mode; unpacking by hand does not.
FROM --platform=linux/amd64 node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS seed
ENV STAINLEX_CACHE_DIR=/opt/stainlex-cache
RUN --mount=type=bind,source=stainlex-cli.tgz,target=/tmp/stainlex-cli.tgz \
    mkdir -p /opt/stainlex/cli \
    && tar -xzf /tmp/stainlex-cli.tgz -C /opt/stainlex/cli --strip-components=1 \
    && cd /opt/stainlex/cli \
    && npm ci --omit=dev --ignore-scripts \
    && chmod 0755 dist/stainlex.mjs \
    && ln -s /opt/stainlex/cli/dist/stainlex.mjs /usr/local/bin/stainlex
# Setup runs on the same installed tree the runtime ships, so it seeds with the tested dependencies.
RUN stainlex monitor setup

# --- Runtime: the released CLI, the seeded cache and nothing else -------------------------------------------------
FROM --platform=linux/amd64 node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f

# The OCI labels. The release workflow passes VERSION (the npm version, such as 0.1.0) and REVISION (the commit
# the tarball was packed from); a hand build should pass both too, or the two labels are empty.
ARG VERSION
ARG REVISION
LABEL org.opencontainers.image.source="https://github.com/stainlexhq/stainlex" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later" \
      org.opencontainers.image.revision="${REVISION}"

# STAINLEX_CACHE_DIR points the CLI at the seeded cache: it finds the pinned Deno and its DENO_DIR there, at the same
# path the seed stage wrote them to, so setup's marker still matches and nothing is fetched at run time.
ENV NODE_ENV=production \
    STAINLEX_CACHE_DIR=/opt/stainlex-cache

# The same install as the seed stage (see there), from the same tarball: the package in /opt/stainlex/cli with
# exactly the production dependencies its shrinkwrap pins, and `stainlex` on the PATH. The npm cache is dropped from
# the layer.
RUN --mount=type=bind,source=stainlex-cli.tgz,target=/tmp/stainlex-cli.tgz \
    mkdir -p /opt/stainlex/cli \
    && tar -xzf /tmp/stainlex-cli.tgz -C /opt/stainlex/cli --strip-components=1 \
    && cd /opt/stainlex/cli \
    && npm ci --omit=dev --ignore-scripts \
    && chmod 0755 dist/stainlex.mjs \
    && ln -s /opt/stainlex/cli/dist/stainlex.mjs /usr/local/bin/stainlex \
    && npm cache clean --force

# The seeded Deno and script-library cache, owned by the user the daemon runs as, because Deno writes to its
# DENO_DIR while it runs a check.
COPY --from=seed --chown=node:node /opt/stainlex-cache /opt/stainlex-cache

# The health script (D-9). It reads /state/daemon-health.json, which the daemon rewrites on every pass beside
# /state/state.json, and exits 1 when the file is stale, missing or invalid. It sits beside the package folder
# (/opt/stainlex/cli), never inside it, so that folder holds only the package.
COPY healthcheck.mjs /opt/stainlex/healthcheck.mjs

# /state holds the state file and the health file; /work/monitors is where the checks are mounted. Both are owned
# by `node` so a fresh named volume on /state inherits a writable owner.
RUN mkdir -p /state /work/monitors && chown -R node:node /state /work
USER node
WORKDIR /work
VOLUME /state

# Docker probes once a minute and marks the container unhealthy after three failed probes in a row. The daemon
# writes its first health file at the start of its first pass, and its passes are at most 60 s apart. The start
# period is the startup grace (the script itself has none): until the first write the file is missing and the
# script exits 1, which Docker ignores for the first two minutes. That covers Node's start, the first read of the
# checks and the slower start under emulation on Apple silicon. A probe that takes over 10 s counts as failed.
HEALTHCHECK --interval=60s --timeout=10s --start-period=2m --retries=3 CMD ["node", "/opt/stainlex/healthcheck.mjs"]

ENTRYPOINT ["stainlex", "monitor", "daemon", "--state", "/state/state.json"]
