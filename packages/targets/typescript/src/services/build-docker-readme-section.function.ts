import type { IMcpServerModel } from '@stainlex/sdk-model';

import { examplePublicUrlOption } from '../constants/mcp-readme-sections.constant.js';
import type { IMcpServerSetting } from '../interfaces/i-mcp-server-setting.js';
import { toCodeBlock } from './to-markdown-text.function.js';
import { toShellWord } from './to-shell-word.function.js';

/** What the README says of the port of a container, beside the command that publishes it (R74). */
const portStatement =
  'Inside the container the server listens on every address, because only a published port leads there. **Publish the port to this machine alone**, as above, unless a proxy with TLS stands in front of the server: `--publish 3000:3000` would open it to your whole network.';

/** What the README says of the image's tag: Docker asks for `latest`, which only a stable version gets. */
const channelStatement =
  'The server is also a Docker image. The commands below run its newest stable version. **Until there is one**, add the tag of the prerelease channel to the name of the image, such as `:alpha` for the version `0.1.0-alpha.1`: without a tag Docker finds nothing.';

/**
 * Writes the MCP package README's section on its Docker image (F31, M9 task 758).
 *
 * @param mcpServer - the server's options. A server whose users sign in through its Worker does not start over HTTP, so it
 *   gets no such command; one that describes where to sign in gets the `--public-url` it needs to start.
 * @param settings - what the server is asked for; `docker run` takes each from the environment it is started in, so no
 *   value is in the command.
 * @returns the section's Markdown, or `null` when the config publishes no image.
 */
export function buildDockerReadmeSection(
  { docker, oauthAuthorizationFlow, oauthResourceMetadata }: IMcpServerModel,
  settings: readonly IMcpServerSetting[],
): string | null {
  const imageName = docker?.imageName ?? null;
  if (docker === null || imageName === null) {
    return null;
  }
  const variables = settings.map(
    ({ environmentVariable }) => `--env ${toShellWord(environmentVariable)}`,
  );
  const image = toShellWord(`${docker.registry}/${imageName}`);
  const toCommand = (flags: readonly string[], words: readonly string[]): string =>
    toCodeBlock('sh', ['docker run --rm', ...flags, ...variables, image, ...words].join(' '));
  return [
    '## Docker',
    channelStatement,
    'For a client that starts the server itself, over stdio:',
    toCommand(['--interactive'], []),
    ...(oauthAuthorizationFlow === null
      ? [
          'For clients that reach it over HTTP:',
          toCommand(
            ['--publish 127.0.0.1:3000:3000'],
            [
              '--transport=http',
              ...(oauthResourceMetadata === null ? [] : [examplePublicUrlOption]),
            ],
          ),
          portStatement,
        ]
      : []),
    ...(settings.length === 0
      ? []
      : ['Set the variables first: `--env` with a name alone passes on the value they have.']),
  ].join('\n\n');
}
