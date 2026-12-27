import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildMcpFileRequest,
  defaultMcpServer,
  withCredentialOptions,
  withRequiredSettings,
} from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpInstallLinkService } from './mcp-install-link.service.js';
import { McpNamingService } from './mcp-naming.service.js';
import { McpReadmeService } from './mcp-readme.service.js';

const namingService = new McpNamingService();
const readmeService = new McpReadmeService(new McpInstallLinkService(namingService), namingService);
const hostileName = 'key|`x`](javascript:alert(1))<b>\n$(rm -rf)';

let model: ISdkModel;

/** Writes the README for the model and the default server. */
async function buildReadme(source: ISdkModel): Promise<string> {
  const [file] = await readmeService.buildFiles(buildMcpFileRequest(source));
  return file?.content ?? '';
}

/** Reads the one link of a README that starts with a prefix. */
function findLink(readme: string, prefix: string): string {
  const start = readme.indexOf(prefix);
  if (start === -1) {
    throw new Error(`no link starts with ${prefix}`);
  }
  return readme.slice(start, readme.indexOf(')', start));
}

beforeAll(async () => {
  model = withCredentialOptions(await buildAcmeFixtureModel(), [
    ['apiKey', 'ACME_API_KEY', 'The key'],
    [hostileName, 'ACME_HOSTILE', null],
  ]);
});

describe('McpReadmeService (F31, D197, M9 task 755)', () => {
  it('gives Cursor the configuration, and no link that a README may not hold', async () => {
    const readme = await buildReadme(model);
    const [, json = ''] = /```json\n([\s\S]*?)\n```/u.exec(readme) ?? [];

    expect(JSON.parse(json)).toEqual({
      mcpServers: {
        acme_api: {
          command: 'npx',
          args: ['-y', 'acme-mcp'],
          env: { ACME_API_KEY: 'your-ACME_API_KEY', ACME_HOSTILE: 'your-ACME_HOSTILE' },
        },
      },
    });
    const [install = ''] = readme.split('## What it does');
    const links = [...install.matchAll(/\]\(([^)]*)\)/gu)].map(([, link = '']) => link);
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((link) => !link.startsWith('https://'))).toEqual([]);
  });

  it('links VS Code through its documented https redirect', async () => {
    const link = findLink(await buildReadme(model), 'https://vscode.dev/redirect?');
    const target = new URL(link).searchParams.get('url') ?? '';

    expect(target.startsWith('vscode:mcp/install?')).toBe(true);
    expect(JSON.parse(decodeURIComponent(target.slice('vscode:mcp/install?'.length)))).toEqual({
      name: 'acme_api',
      type: 'stdio',
      command: 'npx',
      args: ['-y', 'acme-mcp'],
      env: { ACME_API_KEY: 'your-ACME_API_KEY', ACME_HOSTILE: 'your-ACME_HOSTILE' },
    });
  });

  it('names every setting the server needs, in each way to install it', async () => {
    const readme = await buildReadme(withRequiredSettings(model));
    const [install = ''] = readme.split('## What it does');
    const link = findLink(install, 'https://vscode.dev/redirect?');

    expect(install).toContain('"ACME_ORG_ID": "your-ACME_ORG_ID"');
    expect(install).toContain('"ACME_BASE_URL": "your-ACME_BASE_URL"');
    expect(install).toContain('--env ACME_ORG_ID=your-ACME_ORG_ID --env ACME_BASE_URL=');
    expect(install).toContain('`ACME_API_KEY`, `ACME_HOSTILE`, `ACME_ORG_ID`, `ACME_BASE_URL`.');
    expect(decodeURIComponent(decodeURIComponent(link))).toContain('ACME_ORG_ID');
    // It has a default, so nobody has to set it.
    expect(install).not.toContain('ACME_REGION');
  });

  it('says what the bundle is, and that Deno comes with npm but not with the bundle', async () => {
    const readme = await buildReadme(model);

    expect(readme).toContain('`acme_api.mcpb`. It is self-signed');
    expect(readme).toContain('It does not hold Deno');
    expect(readme).toContain('npm installs Deno with the server');
  });

  it('adds the server to Claude Code under its Claude name', async () => {
    expect(await buildReadme(model)).toContain(
      'claude mcp add acme_mcp_api --env ACME_API_KEY=your-ACME_API_KEY --env ACME_HOSTILE=your-ACME_HOSTILE -- npx -y acme-mcp',
    );
  });

  it('lists one header per credential option', async () => {
    const readme = await buildReadme(model);
    const rows = readme.split('\n').filter((line) => line.startsWith('| `'));

    expect(rows).toHaveLength(2);
    const [firstOption] = model.client.options;
    if (firstOption === undefined) {
      throw new Error('the fixture has no option');
    }
    expect(rows[0]).toContain(`\`${namingService.toCredentialHeader(model.client, firstOption)}\``);
  });

  it('says how a caller over HTTP is told apart, and what it can set', async () => {
    const readme = await buildReadme(model);

    expect(readme).toContain("**A caller that sends none uses the server's**");
    expect(readme).toContain('`x-stainless-mcp-client-permissions` takes `allow_http_gets`');
    expect(readme).toContain('It listens on this machine only, unless `--host`');
    expect(readme).toContain('`--public-url=https://mcp.example.com`');
    expect(readme).toContain('`--allowed-origins`');
  });

  it('says how to get a tool for each method, and when the default is better', async () => {
    const readme = await buildReadme(model);

    expect(readme).toContain('### One tool for each API method');
    expect(readme).toContain('**Keep the default** for anything larger.');
    expect(readme).toContain('name it: `--tools=all,code`');
  });

  it('says of HTTP what is true with each OAuth setting', async () => {
    const buildWith = async (parts: Partial<typeof defaultMcpServer>): Promise<string> => {
      const mcpServer = { ...defaultMcpServer, ...parts };
      const [file] = await readmeService.buildFiles({ ...buildMcpFileRequest(model), mcpServer });
      return file?.content ?? '';
    };
    const signedIn = await buildWith({
      oauthResourceMetadata: { authorizationServers: ['https://a.example'], scopesSupported: null },
    });
    expect(signedIn).toContain('`/.well-known/oauth-protected-resource`');
    expect(signedIn).not.toContain("uses the server's");
    expect(signedIn).toContain('--port=3000 --public-url=https://mcp.example.com\n');
    expect(signedIn).toContain('passes it on to the API, which must check it');
    expect(signedIn).toContain('`/.well-known/oauth-protected-resource/mcp`');

    const flow = await buildWith({
      oauthAuthorizationFlow: { tokenUrl: null, authorizationUrl: null, scopes: [] },
    });
    expect(flow).toContain('Cloudflare Worker');
    expect(flow).not.toMatch(/--port=3000|x-acme-api-key/u);
    const plain = await buildWith({});
    expect(plain).not.toMatch(/OAuth|well-known/u);
    expect(plain).toContain('--transport=http --port=3000\n');
  });

  it('says what is true of names, variables and paths, and has no table without a credential', async () => {
    const readme = await buildReadme(model);
    expect(readme).toContain('except `localhost` and IP addresses');
    expect(readme).toContain('a request that sets one is refused');
    expect(readme).toContain('stay in use');
    expect(readme).toContain('--max-code-runs');

    const open = await buildReadme(withCredentialOptions(model, []));
    expect(open).toContain('## Running it remotely');
    expect(open).not.toMatch(/\| Header \||headers below/u);
  });

  it('states what the permissions do and do not protect', async () => {
    const readme = await buildReadme(model);

    expect(readme).toContain('checked on every call made through the server');
    expect(readme).toContain('scoped API key is still the strongest control');
    expect(readme).toContain('--no-client-header-overrides');
    expect(readme).toContain(
      'To allow the named methods alone, add `--code-allow-http-gets=false`.',
    );
  });

  it('keeps hostile names inside their table cell, code span and quotes', async () => {
    const readme = await buildReadme(model);
    const hostileRow = readme
      .split('\n')
      .find((line) => line.includes('ACME_HOSTILE') && line.startsWith('| `'));

    expect(hostileRow?.split(/(?<!\\)\|/u)).toHaveLength(5);
    expect(hostileRow).toContain(String.raw`\<b\>`);
    // The header holds single backticks, so its code span is fenced with two.
    expect(hostileRow?.startsWith('| ``x-acme-key')).toBe(true);
    expect(readme.split('\n').filter((line) => line.startsWith('claude mcp add'))).toHaveLength(1);
  });

  it('shows the Docker image over stdio, and over HTTP on this machine alone (R74)', async () => {
    const [file] = await readmeService.buildFiles({
      ...buildMcpFileRequest(withCredentialOptions(model, [['api_key', 'ACME_API_KEY', null]])),
      mcpServer: {
        ...defaultMcpServer,
        docker: { imageName: "acme/m'cp", registry: 'ghcr.io', releaseEnvironment: null },
      },
    });
    const [, section = ''] = file?.content.split('## Docker\n') ?? [];
    const commands = section.split('\n').filter((line) => line.startsWith('docker run'));
    expect(section.indexOf('`:alpha`')).toBeGreaterThan(-1);
    expect(section.indexOf('`:alpha`')).toBeLessThan(section.indexOf('docker run --rm'));

    expect(commands).toEqual([
      expect.stringMatching(
        /^docker run --rm --interactive --env ACME_API_KEY '?"?ghcr\.io\/acme/u,
      ),
      expect.stringMatching(
        /^docker run --rm --publish 127\.0\.0\.1:3000:3000 --env ACME_API_KEY .* --transport=http$/u,
      ),
    ]);
    expect(section).toContain('Publish the port to this machine alone');
  });

  it('gives a Docker command over HTTP only when the server starts with it', async () => {
    const listCommands = async (options: Partial<typeof defaultMcpServer>): Promise<string[]> => {
      const [file] = await readmeService.buildFiles({
        ...buildMcpFileRequest(model),
        mcpServer: {
          ...defaultMcpServer,
          docker: { imageName: 'acme/mcp', registry: 'ghcr.io', releaseEnvironment: null },
          ...options,
        },
      });
      return (file?.content ?? '').split('\n').filter((line) => line.startsWith('docker run'));
    };

    // Its users sign in through the Worker, and the server refuses `--transport=http`.
    const flow = await listCommands({
      oauthAuthorizationFlow: { tokenUrl: null, authorizationUrl: null, scopes: [] },
    });
    expect(flow).toEqual([expect.stringContaining('--interactive')]);
    // It does not start over HTTP without `--public-url`.
    const signedIn = await listCommands({
      oauthResourceMetadata: { authorizationServers: ['https://a.example'], scopesSupported: null },
    });
    expect(signedIn).toEqual([
      expect.stringContaining('--interactive'),
      expect.stringMatching(/ --transport=http --public-url=https:\/\/mcp\.example\.com$/u),
    ]);
  });

  it('writes nothing without a Docker image, for the Worker slot, and for a tool that is off', async () => {
    const [file] = await readmeService.buildFiles({
      ...buildMcpFileRequest(model),
      mcpServer: { ...defaultMcpServer, isCodeToolEnabled: false },
    });

    expect(file?.content).not.toMatch(/docker|cloudflare|worker/iu);
    expect(file?.content).not.toContain('`execute`');
    expect(file?.content).toContain('`search_docs`');
  });
});
