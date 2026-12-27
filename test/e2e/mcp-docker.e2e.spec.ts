import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { EnvService } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createMcpStdioSession } from '../support/mcp-stdio-session.mts';
import { repositoryRoot, runTool, testTimeoutMs } from './e2e-support.js';
import type { IMcpImageCase } from './interfaces/i-mcp-image-case.js';
import { buildMcpFixtureSdk, mcpSdkOutputPath } from './mcp-server-support.js';

/**
 * The Docker image of a generated MCP server (F31, M9 task 758), built by its own `Dockerfile` and called over stdio and
 * over HTTP. Nothing is pushed, and the image and its containers are removed.
 *
 * It needs Docker and the network, which the other suites do without, so it runs only when `STAINLEX_MCP_DOCKER=1` asks.
 */
const isAsked = new EnvService().resolveProcessEnvironment().STAINLEX_MCP_DOCKER === '1';

/** Whether the server serves HTTP: this half waits for `m9/http` (M9 task 751) and runs by itself once that is merged. */
const isHttpWritten = existsSync(
  join(repositoryRoot, 'packages/targets/typescript/runtime/mcp-server/src/http.ts'),
);

const image = `stainlex-e2e-mcp:${String(process.pid)}`;
const container = `stainlex-e2e-mcp-${String(process.pid)}`;
const imageTimeoutMs = testTimeoutMs * 4;

/** Runs Docker and gives what it printed; fails with that text when Docker does. */
async function runDocker(args: readonly string[], cwd = repositoryRoot): Promise<string> {
  const { exitCode, output } = await runTool('docker', args, cwd);
  if (exitCode !== 0) {
    throw new Error(`docker ${args.join(' ')} exited ${String(exitCode)}:\n${output}`);
  }
  return output;
}

/** The image with Deno, and the one without, whose first process is the server itself. */
const images: ReadonlyArray<readonly [string, IMcpImageCase]> = [
  [
    'that runs code',
    {
      isCodeToolEnabled: true,
      user: '1000',
      tool: 'execute',
      input: { code: 'async function run() { return 20 + 22; }' },
      answer: '42',
    },
  ],
  [
    'that only searches the documentation',
    {
      isCodeToolEnabled: false,
      user: '65534',
      tool: 'search_docs',
      input: { query: 'retrieve an account', language: 'typescript' },
      answer: 'accounts.retrieve',
    },
  ],
];

describe.skipIf(!isAsked).each(images)(
  'the Docker image of a generated MCP server %s',
  (_name, server) => {
    let scratch: string;

    beforeAll(async () => {
      scratch = mkdtempSync(join(tmpdir(), 'stainlex-mcp-docker-'));
      const directory = join(scratch, 'fixture');
      await buildMcpFixtureSdk(
        directory,
        `, options: { mcp_server: { enable_code_tool: ${String(server.isCodeToolEnabled)}, publish: { docker: acme/mcp } } }`,
      );
      const sdkPath = join(directory, mcpSdkOutputPath);
      writeFileSync(join(sdkPath, '.env'), 'PLANTED=secret\n');
      writeFileSync(join(sdkPath, 'packages/mcp-server/.env.local'), 'PLANTED=secret\n');
      await runDocker(
        ['build', '--file', 'packages/mcp-server/Dockerfile', '--tag', image, '.'],
        sdkPath,
      );
    }, imageTimeoutMs);

    afterAll(() => {
      spawnSync('docker', ['rm', '--force', container]);
      spawnSync('docker', ['rmi', '--force', image]);
      rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }, testTimeoutMs);

    it(
      'holds no source, no secret and no package manager, and runs without rights',
      async () => {
        const list =
          'id -u; ls -A /server; find / -xdev \\( -name ".env*" -o -name npm -o -name pnpm -o -name yarn \\) -not -path "/proc/*" 2>/dev/null; true';
        const output = await runDocker(['run', '--rm', '--entrypoint', 'sh', image, '-c', list]);

        expect(output.trim().split(/\r?\n/u)).toEqual([
          server.user,
          'LICENSE',
          'README.md',
          'dist',
          'node_modules',
          'package.json',
          'src',
        ]);
      },
      testTimeoutMs,
    );

    it(
      'answers over stdio',
      async () => {
        const session = await createMcpStdioSession({
          command: 'docker',
          args: ['run', '--rm', '--interactive', '--env', 'ACME_API_KEY=test-key', image],
          cwd: scratch,
          env: {},
          requestTimeoutMs: 60_000,
        });
        try {
          const result = await session.callTool(server.tool, { ...server.input });
          expect(result).not.toMatchObject({ isError: true });
          expect(JSON.stringify(result)).toContain(server.answer);
        } finally {
          expect(await session.close()).toBe(0);
        }
      },
      testTimeoutMs,
    );

    it(
      'stops when asked, over stdio',
      async () => {
        await runDocker(['run', '--detach', '--interactive', '--name', container, image]);
        await vi.waitFor(
          async () => {
            const processes = await runDocker(['top', container]);
            expect(processes).toContain('/server/dist/index.js');
          },
          { timeout: 60_000, interval: 500 },
        );
        // The server listens for the signal once it has loaded its modules.
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        await runDocker(['stop', '--time', '8', container]);
        const state = await runDocker(['inspect', '--format', '{{.State.ExitCode}}', container]);
        expect(state.trim()).toBe('0');
        await runDocker(['rm', '--force', container]);
      },
      testTimeoutMs,
    );

    it.skipIf(!isHttpWritten)(
      'answers over HTTP on a port of this machine alone, and stops when asked (R74)',
      async () => {
        const flags = ['--detach', '--name', container, '--publish', '127.0.0.1::3000'];
        await runDocker([
          'run',
          ...flags,
          '--env',
          'ACME_API_KEY=test-key',
          image,
          '--transport=http',
        ]);
        const address = (await runDocker(['port', container, '3000/tcp'])).trim();
        expect(address).toMatch(/^127\.0\.0\.1:\d+$/u);
        await vi.waitFor(
          async () => {
            expect((await fetch(`http://${address}/health`)).status).toBe(200);
          },
          { timeout: 60_000, interval: 500 },
        );
        const client = new Client({ name: 'stainlex-test-client', version: '0.0.0' });
        await client.connect(new StreamableHTTPClientTransport(new URL(`http://${address}/`)));
        const result = await client.callTool({ name: server.tool, arguments: { ...server.input } });
        expect(JSON.stringify(result)).toContain(server.answer);
        await client.close();

        await runDocker(['stop', '--time', '8', container]);
        const state = await runDocker(['inspect', '--format', '{{.State.ExitCode}}', container]);
        expect(state.trim()).toBe('0');
      },
      testTimeoutMs,
    );
  },
);
