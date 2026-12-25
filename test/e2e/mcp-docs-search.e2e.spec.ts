import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IDocsSearchMethodEntry } from '../../packages/writer-kit/src/index.js';
import { resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import {
  buildMcpFixtureSdk,
  installMcpServer,
  isMcpInstallSkipped,
  mcpSdkOutputPath,
  mcpServerPath,
  openMcpSession,
} from './mcp-server-support.js';
import type { IMcpStdioSession } from '../support/interfaces/i-mcp-stdio-session.ts';

/**
 * The generated MCP server's documentation search (F31, D194, M9 task 750), over stdio: the index a build writes,
 * then an index of the suite's own, which the server reads from the same files.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-docs-search');
const serverDirectory = join(scratchRoot, 'sdk', mcpSdkOutputPath, mcpServerPath);
const indexPath = join(serverDirectory, 'src/docs-index.json');

/** Describes one method of the suite's own index. */
function toEntry(qualified: string, endpoint: string, description: string): IDocsSearchMethodEntry {
  return {
    name: qualified,
    endpoint,
    httpMethod: 'post',
    summary: '',
    description,
    stainlessPath: qualified,
    qualified,
    perLanguage: {
      typescript: { method: qualified, example: `await ${qualified}();` },
      python: { method: `${qualified}_py`, example: `${qualified}_py()` },
      http: { example: `curl https://api.acme.test${endpoint}` },
    },
  };
}

/** Every method is about refunds in its description; one is named after them, and one has them in its path. */
const entries = [
  toEntry(
    'client.accounts.list',
    '/accounts',
    'Refund, refund, refund: every refund of an account.',
  ),
  toEntry('client.payments.reverse', '/payments/refund', 'Gives the money back.'),
  toEntry('client.refunds.create', '/reversals', 'Gives the money back.'),
  ...Array.from({ length: 12 }, (_, index) =>
    toEntry(`client.widgets.step${String(index)}`, '/widgets', 'x'.repeat(12_000)),
  ),
];

/** Searches through a server started for this one call. */
async function search(
  input: Parameters<IMcpStdioSession['callTool']>[1],
  options: readonly string[] = [],
): Promise<{ text: string; isError: boolean }> {
  const session = await openMcpSession(serverDirectory, ['dist/index.js', ...options]);
  try {
    const { content, isError } = await session.callTool('search_docs', input);
    const [block] = content;
    if (block?.type !== 'text') {
      throw new Error('search_docs returned no text');
    }
    return { text: block.text, isError: isError === true };
  } finally {
    expect(await session.close()).toBe(0);
  }
}

/** The headings of the results, in order. */
const headingsOf = (text: string): string[] =>
  [...text.matchAll(/^## (.+)$/gmu)].map(([, heading = '']) => heading);

describe.skipIf(isMcpInstallSkipped)(
  'the generated MCP server documentation search (F31, M9 task 750)',
  { timeout: testTimeoutMs },
  () => {
    let builtIndex = '';

    beforeAll(async () => {
      rmSync(scratchRoot, { recursive: true, force: true });
      await buildMcpFixtureSdk(join(scratchRoot, 'sdk'), ', options: { mcp_server: true }');
      await installMcpServer(serverDirectory);
      builtIndex = readFileSync(indexPath, 'utf8');
    }, testTimeoutMs);

    afterAll(() => {
      rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });

    it('finds a method and the README in what a build writes', async () => {
      const method = await search({ query: 'create an account', language: 'typescript' });
      expect(headingsOf(method.text)[0]).toBe('client.accounts.create');
      expect(method.text).toContain('`POST /accounts`');
      expect(method.text).toContain('```typescript\n');

      const readme = await search({ query: 'installation', language: 'typescript' });
      expect(headingsOf(readme.text)[0]).toMatch(/^README: /u);
    });

    describe('over an index of its own', () => {
      beforeAll(() => {
        writeFileSync(indexPath, JSON.stringify(entries));
        writeFileSync(
          join(serverDirectory, 'src/readmes/python.md'),
          '# Python\n\n## Pagination\n',
        );
      });

      afterAll(() => {
        writeFileSync(indexPath, builtIndex);
      });

      it('ranks a name match above a description match', async () => {
        const { text } = await search({ query: 'refund', language: 'typescript' });
        const headings = headingsOf(text);

        expect(headings).toHaveLength(3);
        expect(headings.slice(0, 2).sort()).toEqual([
          'client.payments.reverse',
          'client.refunds.create',
        ]);
        expect(headings[2]).toBe('client.accounts.list');
      });

      it('returns the python example when language is python', async () => {
        const { text } = await search({ query: 'refunds create', language: 'python' });

        expect(headingsOf(text)[0]).toBe('client.refunds.create_py');
        expect(text).toContain('```python\nclient.refunds.create_py()\n```');
        expect(text).not.toContain('await client');
      });

      it('keeps the README of another language out of the results', async () => {
        const inPython = await search({ query: 'pagination', language: 'python' });
        const inHttp = await search({ query: 'pagination', language: 'http' });

        expect(headingsOf(inPython.text)).toEqual(['README: Pagination']);
        expect(headingsOf(inHttp.text)).toEqual([]);
        expect(inHttp).toMatchObject({
          isError: false,
          text: expect.stringContaining('Nothing') as string,
        });
      });

      it('names the valid languages when the language is unknown or missing', async () => {
        for (const language of ['ruby', null]) {
          const { text, isError } = await search({ query: 'refund', language });
          expect(isError).toBe(true);
          expect(text).toContain('Use one of: typescript, python, http.');
        }
      });

      it('returns the best ten results, and says how many there are', async () => {
        writeFileSync(
          indexPath,
          JSON.stringify(entries.map((entry) => ({ ...entry, description: 'A gadget.' }))),
        );
        const short = await search({ query: 'gadget', language: 'http' });
        writeFileSync(indexPath, JSON.stringify(entries));
        expect(headingsOf(short.text)).toHaveLength(10);
        expect(short.text).toContain('best 10 of 15 matches');
        expect(short.text).toContain('narrow');
      });

      it('truncates past 100000 characters with the notice', async () => {
        const { text } = await search({ query: 'widgets', language: 'http' });
        const noticeStart = text.indexOf('\n\n[Cut at 100000 characters.');

        expect(noticeStart).toBe(100_000);
        expect(text.slice(noticeStart)).toContain('more specific words');
      });

      it('loads --docs-dir markdown', async () => {
        const docsDirectory = join(scratchRoot, 'guides');
        mkdirSync(join(docsDirectory, 'topics'), { recursive: true });
        writeFileSync(
          join(docsDirectory, 'topics/webhooks.md'),
          '# Webhooks\n\nIntro.\n\n## Signatures\n\nCheck the HMAC.\n\n```sh\n# not a heading\n```\n',
        );
        writeFileSync(join(docsDirectory, 'notes.txt'), 'HMAC');
        const input = { query: 'hmac', language: 'http' };

        expect(headingsOf((await search(input)).text)).toEqual([]);
        const { text } = await search(input, ['--docs-dir', docsDirectory]);
        expect(headingsOf(text)).toEqual(['topics/webhooks.md: Signatures']);
        expect(text).toContain('# not a heading');
        expect(text).not.toContain('Intro.');
      });
    });

    it('does not start without the --docs-dir folder it is given', async () => {
      const missing = join(scratchRoot, 'missing-guides');
      const run = await runTool(
        process.execPath,
        ['dist/index.js', '--docs-dir', missing],
        serverDirectory,
      );
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('missing-guides');
      expect(run.stdout).toBe('');
    });
  },
);
