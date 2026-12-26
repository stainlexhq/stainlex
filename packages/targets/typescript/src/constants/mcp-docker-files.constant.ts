import {
  type IMcpDockerPublishingModel,
  mcpServerPackageDirectory,
  PackageManager,
} from '@stainlex/sdk-model';
import {
  pinnedDockerBuildPushActionReference,
  pinnedCheckoutActionReference,
  pinnedDockerLoginActionReference,
  pinnedSetupBuildxActionReference,
  pinnedSetupNodeActionReference,
} from '@stainlex/writer-kit';

import { mcpDenoVersions } from './mcp-deno-version.constant.js';

/** Where the image's build file is written: in the server's package, built from the SDK's root (F31, M9 task 758). */
export const mcpDockerfilePath = `${mcpServerPackageDirectory}/Dockerfile`;

/** Where the script that chooses the image's tags is written. */
export const dockerTagsScriptPath = 'bin/docker-tags';

/** The variable and the secret the workflow logs in to the registry with (stainlex's own names). */
export const dockerCredentialNames = { username: 'DOCKER_USERNAME', token: 'DOCKER_TOKEN' };

/** The image the Node program and the build come from. */
const nodeImage = 'node:24-alpine';

/**
 * What the last stage is made from. Both images are Alpine, and neither has a package manager for Node, a compiler or the
 * SDK's source. Deno's own image has the C library that Deno needs, which Alpine lacks, and a user without rights.
 */
const runtimeStages = {
  withDeno: {
    image: `denoland/deno:alpine-${mcpDenoVersions.installed}`,
    user: '1000:1000',
    environment: ' DENO_PATH=/bin/deno',
    // The image's own first process, which passes signals on and clears up after the sandboxes the server starts.
    command: '"/tini", "--", "node"',
  },
  withoutDeno: {
    image: 'alpine:3.25',
    user: '65534:65534',
    environment: '',
    command: '"node"',
  },
};

/**
 * Builds the text of the image's `Dockerfile`.
 *
 * @param packageManager - the SDK's package manager. The Node image has npm and Yarn; pnpm is installed.
 * @param isCodeToolEnabled - whether the server runs code, and so needs Deno.
 * @returns the file.
 * @remarks
 * - The first stage builds the SDK and the server as `scripts/build-all` does, less the MCPB bundle, and fills
 *   `/server` as the bundle is filled (`scripts/install-package`), so the image, the bundle and npm hold one server (R67).
 * - The last stage only copies, so an image for another kind of processor needs no emulation.
 * - `MCP_SERVER_HOST` is `--host` (R74): inside a container, an address only the container can reach serves nobody.
 *   It does nothing over stdio.
 */
export function buildMcpDockerfile(
  packageManager: PackageManager,
  isCodeToolEnabled: boolean,
): string {
  const stage = isCodeToolEnabled ? runtimeStages.withDeno : runtimeStages.withoutDeno;
  return `# The MCP server as a Docker image. Build it from the root of the repository:
#   docker build --file ${mcpDockerfilePath} --tag mcp-server .
#
# \`docker run --interactive\` serves one client over stdio. \`--transport=http\` after the image's name serves HTTP on port
# 3000. The server then listens on every address of the container, so publish the port to this machine alone,
# \`--publish 127.0.0.1:3000:3000\`, unless a proxy with TLS stands in front of it.

# This stage makes JavaScript, which is the same for every kind of processor, so it runs on the builder's own.
FROM --platform=$BUILDPLATFORM ${nodeImage} AS build
RUN apk add --no-cache bash${packageManager === PackageManager.pnpm ? ' && npm install --global pnpm' : ''}
WORKDIR /sdk
COPY . .
RUN bash ./scripts/bootstrap
RUN bash ./scripts/build && bash ./${mcpServerPackageDirectory}/build --no-bundle
RUN bash ./${mcpServerPackageDirectory}/scripts/install-package /server

FROM ${nodeImage} AS node

FROM ${stage.image}
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/lib/libstdc++.so.6 /usr/lib/libgcc_s.so.1 /usr/lib/
COPY --from=build /server /server
ENV NODE_ENV=production MCP_SERVER_HOST=0.0.0.0${stage.environment}
EXPOSE 3000
USER ${stage.user}
ENTRYPOINT [${stage.command}, "/server/dist/index.js"]
`;
}

/**
 * The text of the root `.dockerignore`: everything stays out but what the image's build reads, so a file nobody thought
 * of, such as an `.env` or a key, never reaches a builder or a layer.
 */
export const mcpDockerIgnore = `# Everything stays out of the Docker build but what it reads.
*
!LICENSE*
!README.md
!package.json
!package-lock.json
!npm-shrinkwrap.json
!pnpm-lock.yaml
!pnpm-workspace.yaml
!yarn.lock
!tsconfig*.json
!scripts
!src
!packages

# Of those, what holds a secret or is made by a build.
**/.env*
**/.git
**/.npmrc
**/.yarnrc*
**/node_modules
packages/*/dist
packages/*/publish
packages/*/bundle-staging
packages/*/sdk-tarball
packages/*/*.mcpb
`;

/** The last steps of the workflow: the image, or the tags of one that a run before this pushed. */
const dockerImageSteps = `      - name: Set up Buildx
        uses: ${pinnedSetupBuildxActionReference}

      - name: Build and push the image
        if: steps.tags.outputs.published == 'false'
        uses: ${pinnedDockerBuildPushActionReference}
        with:
          context: .
          file: ${mcpDockerfilePath}
          platforms: linux/amd64,linux/arm64
          push: true
          provenance: mode=max
          sbom: true
          tags: \${{ steps.tags.outputs.tags }}

      - name: Give the image that is there the tags it lacks
        if: steps.tags.outputs.published == 'true'
        run: |
          mapfile -t TAGS <<< "$IMAGE_TAGS"
          docker buildx imagetools create "\${TAGS[@]/#/--tag=}" "\${TAGS[0]}"
        env:
          IMAGE_TAGS: \${{ steps.tags.outputs.tags }}
`;

/**
 * Builds the text of `.github/workflows/docker-mcp.yml`, which builds the image of a published release and pushes it.
 *
 * @param docker - the registry and the environment the job runs in.
 * @returns the workflow.
 * @remarks
 * - Run again after a failure, it does what is missing: an image that was pushed is not built again, and only gets the
 *   tags it lacks.
 * - The registry's address and the environment are JSON strings, which YAML reads as text whatever they hold. The tags
 *   reach the shell in a variable.
 * - `contents: read` is all the job may do. The registry's token is in the two steps that need it and never on disk in
 *   the repository.
 */
export function buildMcpDockerWorkflow({
  registry,
  releaseEnvironment,
}: Pick<IMcpDockerPublishingModel, 'registry' | 'releaseEnvironment'>): string {
  const { username, token } = dockerCredentialNames;
  const environment =
    releaseEnvironment === null ? '' : `    environment: ${JSON.stringify(releaseEnvironment)}\n`;
  return `# Builds the MCP server's Docker image and pushes it, when a GitHub release is published. To finish a release that
# failed, run it by hand on that release's tag. It needs the ${username} variable and the ${token} secret.
name: Publish MCP Docker image
on:
  workflow_dispatch:

  release:
    types: [published]

# One at a time, so that two releases never choose their tags at once.
concurrency:
  group: docker-mcp
  cancel-in-progress: false

jobs:
  docker:
    name: docker
    runs-on: ubuntu-latest
${environment}    permissions:
      contents: read

    steps:
      - uses: ${pinnedCheckoutActionReference}
        with:
          persist-credentials: false

      - name: Set up Node
        uses: ${pinnedSetupNodeActionReference}
        with:
          node-version: '20'

      - name: Choose the tags
        id: tags
        run: |
          TAGS="$(node ./${dockerTagsScriptPath})"
          IS_PUBLISHED="$(node ./${dockerTagsScriptPath} --published)"
          {
            echo "published=$IS_PUBLISHED"
            echo 'tags<<END_OF_TAGS'
            echo "$TAGS"
            echo 'END_OF_TAGS'
          } >> "$GITHUB_OUTPUT"
        env:
          ${username}: \${{ vars.${username} }}
          ${token}: \${{ secrets.${token} }}

      - name: Log in to the registry
        uses: ${pinnedDockerLoginActionReference}
        with:
          registry: ${JSON.stringify(registry)}
          username: \${{ vars.${username} }}
          password: \${{ secrets.${token} }}

${dockerImageSteps}`;
}
