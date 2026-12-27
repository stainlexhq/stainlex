# The MCP server as a Docker image. Build it from the root of the repository:
#   docker build --file packages/mcp-server/Dockerfile --tag mcp-server .
#
# `docker run --interactive` serves one client over stdio. `--transport=http` after the image's name serves HTTP on port
# 3000. The server then listens on every address of the container, so publish the port to this machine alone,
# `--publish 127.0.0.1:3000:3000`, unless a proxy with TLS stands in front of it.

# This stage makes JavaScript, which is the same for every kind of processor, so it runs on the builder's own.
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
RUN apk add --no-cache bash && npm install --global pnpm
WORKDIR /sdk
COPY . .
RUN bash ./scripts/bootstrap
RUN bash ./scripts/build && bash ./packages/mcp-server/build --no-bundle
RUN bash ./packages/mcp-server/scripts/install-package /server

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS node

FROM denoland/deno:alpine-2.9.9@sha256:745ae2e79e43783b1847e2ab2af42d1ce86ae16ac8c48957ced7c227483b4ff4
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/lib/libstdc++.so.6 /usr/lib/libgcc_s.so.1 /usr/lib/
COPY --from=build /server /server
ENV NODE_ENV=production MCP_SERVER_HOST=0.0.0.0 DENO_PATH=/bin/deno
EXPOSE 3000
USER 1000:1000
ENTRYPOINT ["/tini", "--", "node", "/server/dist/index.js"]
