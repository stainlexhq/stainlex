import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildMcpFileRequest,
  defaultMcpServer,
  withCredentialOptions,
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
  it('encodes the Cursor config from canonical JSON', async () => {
    const link = findLink(
      await buildReadme(model),
      'cursor://anysphere.cursor-deeplink/mcp/install?',
    );
    const params = new URL(link).searchParams;

    expect(params.get('name')).toBe('acme_api');
    expect(Buffer.from(params.get('config') ?? '', 'base64').toString('utf8')).toBe(
      '{"args":["-y","acme-mcp"],"command":"npx","env":{"ACME_API_KEY":"your-ACME_API_KEY","ACME_HOSTILE":"your-ACME_HOSTILE"}}',
    );
  });

  it('links VS Code directly', async () => {
    const readme = await buildReadme(model);
    const link = findLink(readme, 'vscode:mcp/install?');
    const payload: unknown = JSON.parse(
      decodeURIComponent(link.slice('vscode:mcp/install?'.length)),
    );

    expect(payload).toEqual({
      name: 'acme_api',
      type: 'stdio',
      command: 'npx',
      args: ['-y', 'acme-mcp'],
      env: { ACME_API_KEY: 'your-ACME_API_KEY', ACME_HOSTILE: 'your-ACME_HOSTILE' },
    });
    expect(readme).not.toContain('insiders.vscode.dev');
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

  it('writes nothing for the Docker and Worker slots, and a tool that is off', async () => {
    const [file] = await readmeService.buildFiles({
      ...buildMcpFileRequest(model),
      mcpServer: { ...defaultMcpServer, isCodeToolEnabled: false },
    });

    expect(file?.content).not.toMatch(/docker|cloudflare|worker/iu);
    expect(file?.content).not.toContain('`execute`');
    expect(file?.content).toContain('`search_docs`');
  });
});
