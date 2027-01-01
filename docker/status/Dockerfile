# The image for `stainlex status` (F50, design part 3 §20), published as ghcr.io/stainlexhq/stainlex-status.
#
# It is built from the packed npm tarball, the exact file being released, as the monitor's image is (docker/monitor/).
# The build context is this directory, and it must hold that tarball under the name `stainlex-cli.tgz`. The release
# workflow's image job copies it here before it builds. To build by hand from the repository root:
#
#   pnpm pack:cli
#   cp apps/cli/release/stainlex-cli-*.tgz docker/status/stainlex-cli.tgz
#   docker build --build-arg VERSION=<version> --build-arg REVISION="$(git rev-parse HEAD)" \
#     -t stainlex-status docker/status
#
# The copy is git-ignored (docker/status/*.tgz). Only the tarball and healthcheck.mjs are taken from the context.
#
# It runs on amd64 and arm64. The package is installed on the processor of the machine that builds, for the processor of
# the image (`npm ci --cpu`), and the runtime stage only copies, so no build runs under emulation.
#
# No secret is baked in: the keys of the stores reach the container only as environment variables at run time, from the
# `.env` that `stainlex status init` writes.

# Both stages use the same base, pinned by its version tag and by the digest of its multi-arch image index (from
# `docker buildx imagetools inspect node:26.15.0-bookworm-slim`), so a re-pushed tag cannot change the image.

# --- Install: everything the image adds to its base, under /image --------------------------------------------------
# The tarball is unpacked and `npm ci` runs there, so that npm-shrinkwrap.json is the root lockfile, which it installs
# exactly; docker/monitor/Dockerfile says why `npm install <tarball>` would not. `stainlex` reaches the PATH through a
# link to the package's bin, made executable here because only an npm install sets a bin's mode.
#
# /state holds the database, and /work is where `status.yml` and a page's folder are mounted. As in /tmp, every user may
# write there, so the image also runs as another user (`docker run --user`): `status init` writes into a folder of
# whoever runs it. A new volume on /state inherits this.
FROM --platform=$BUILDPLATFORM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS install
ARG TARGETARCH
RUN --mount=type=bind,source=stainlex-cli.tgz,target=/tmp/stainlex-cli.tgz \
    mkdir -p /image/opt/stainlex/cli /image/opt/stainlex/bin \
    && tar -xzf /tmp/stainlex-cli.tgz -C /image/opt/stainlex/cli --strip-components=1 \
    && cd /image/opt/stainlex/cli \
    && npm ci --omit=dev --ignore-scripts --cpu="$(test "$TARGETARCH" = amd64 && echo x64 || echo "$TARGETARCH")" \
    && chmod 0755 dist/stainlex.mjs \
    && ln -s ../cli/dist/stainlex.mjs /image/opt/stainlex/bin/stainlex \
    && install -d -m 1777 /image/state /image/work

# --- Runtime: the released CLI and nothing else --------------------------------------------------------------------
FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214

# The OCI labels. The release workflow passes VERSION (the npm version, such as 0.5.0) and REVISION (the commit the
# tarball was packed from); a hand build should pass both too, or the two labels are empty.
ARG VERSION
ARG REVISION
LABEL org.opencontainers.image.source="https://github.com/stainlexhq/stainlex" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later" \
      org.opencontainers.image.revision="${REVISION}"

# The memory of the server, for its budget of 256 MB (design part 3 §18). Measured on amd64 with a page of 1,100
# components, publishing while people use the admin: it runs in a container of 256 MB, about 210 MB of it private. It needs
# both settings. Without limits the heap grows to over 500 MB, since Node sees the memory of the whole machine. With a
# limited heap alone, what Node needs only while it loads the CLI is not given back, and a container of 256 MB is killed
# before it answers. A heap of 96 MB also holds, but the admin is then several times slower under load.
ENV NODE_ENV=production \
    NODE_OPTIONS="--max-old-space-size=128 --max-semi-space-size=4" \
    MALLOC_ARENA_MAX=2 \
    MALLOC_TRIM_THRESHOLD_=131072 \
    PATH=/opt/stainlex/bin:$PATH

COPY --from=install /image/ /
COPY healthcheck.mjs /opt/stainlex/healthcheck.mjs

USER node
WORKDIR /work
VOLUME /state
# The admin, and the port where readers sign up for emails, which is open only with `subscriberUrl` in `status.yml`.
EXPOSE 8080 8081

# Healthy means that the server finished the work of a minute in the last three minutes, which it first does right after
# it starts. While it starts, Docker asks every second, so that `docker compose up --wait` goes on at once; Docker before
# version 25 asks after 30 seconds. After that a probe each 30 seconds is enough, since the answer changes slowly.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=1s --retries=3 CMD ["node", "/opt/stainlex/healthcheck.mjs"]

# The server is the container's first process, with no shell around it, so SIGTERM reaches it: it finishes the pass under
# way and stops by itself, well within the 10 seconds after which Docker kills.
ENTRYPOINT ["stainlex", "status"]
CMD ["serve"]
