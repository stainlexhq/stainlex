import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { request as sendRequest } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { runTool, testTimeoutMs } from './e2e-support.js';
import type { IMcpHttpServer, IMcpRequestOptions } from './interfaces/i-mcp-http-server.js';
import {
  connectMcpClient,
  sendToMcpServer,
  toToolCall,
  useMcpHttpSuite,
} from './mcp-http-support.js';
import { isMcpInstallSkipped } from './mcp-server-support.js';

/**
 * What the generated MCP server does over HTTP when it is asked for too much (F31, M9 task 751; R78): limits, how many
 * programs run, calls that are cancelled, how it stops, and where it listens.
 */

const retrieve = toToolCall('execute', { code: 'GET /accounts/1' });
const wait = toToolCall('execute', { code: 'wait' });
const listTools = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

describe.skipIf(isMcpInstallSkipped)(
  'the limits of the generated MCP server over HTTP (F31, M9 task 751)',
  { timeout: testTimeoutMs },
  () => {
    const suite = useMcpHttpSuite('mcp-http-limits');
    const { serverDirectory, start } = suite;

    describe('limits', () => {
      const bigText = 'a'.repeat(5 * 1024 * 1024);

      it.each<[string, number, IMcpRequestOptions]>([
        ['a body that is not JSON', 400, { body: 'sk-secret-zzz' }],
        ['a list of messages', 400, { body: `[${retrieve},${retrieve}]` }],
        [
          'a body that says it is too long',
          413,
          { headers: { 'content-length': 5e6 }, body: bigText.slice(0, 5e6) },
        ],
        [
          'a body that turns out too long',
          413,
          { headers: { 'transfer-encoding': 'chunked' }, body: bigText },
        ],
        ['headers that are too long', 431, { headers: { 'x-long': 'a'.repeat(20_000) } }],
        [
          'text that is not said to be JSON',
          415,
          { headers: { 'content-type': 'text/plain' }, body: listTools },
        ],
      ])('refuses %s', async (_, status, options) => {
        const server = await start();
        // While a long body is still being sent, the connection may end before its answer is read.
        const answer = await sendToMcpServer(server, options).catch(() => null);

        if (status === 413) {
          await vi.waitFor(() => expect(server.log()).toContain('"status":413'));
        }
        expect(answer?.status ?? 413).toBe(status);
        expect((await sendToMcpServer(server, { body: listTools })).status).toBe(200);
        expect(server.log()).not.toContain('sk-secret');
      });

      it.each([
        ['headers', 'POST / HTTP/1.1\r\nhost: localhost\r\n'],
        [
          'body',
          'POST / HTTP/1.1\r\nhost: localhost\r\ncontent-type: application/json\r\ncontent-length: 9\r\n\r\n{',
        ],
      ])('gives up on a request whose %s never end', async (_, text) => {
        const limits = {
          headerMilliseconds: 300,
          arrivalMilliseconds: 600,
          checkMilliseconds: 100,
        };
        const server = await start([], suite.environment(), { limits });
        const startedAt = performance.now();
        const answer = await new Promise<string>((resolve, reject) => {
          let received = '';
          const socket = connect(server.port, '127.0.0.1', () => socket.write(text));
          socket.setEncoding('utf8').on('data', (part: string) => (received += part));
          socket.once('error', reject);
          socket.once('close', () => {
            resolve(received);
          });
        });

        expect(answer).toMatch(/^HTTP\/1\.1 408 /u);
        expect(performance.now() - startedAt).toBeLessThan(5000);
      });

      it('cuts off an answer that takes too long, and stops its call', async () => {
        const server = await start([], suite.environment(), {
          limits: { answerMilliseconds: 500 },
        });

        await expect(sendToMcpServer(server, { body: wait })).rejects.toThrow();
        await vi.waitFor(() => expect(server.log()).toContain('run stopped'), 20_000);
      });

      it('stops a call when its client leaves', async () => {
        const server = await start();
        const call = sendRequest({
          host: '127.0.0.1',
          port: server.port,
          method: 'POST',
          headers: {
            accept: 'application/json, text/event-stream',
            'content-type': 'application/json',
            'mcp-session-id': 'gone',
          },
        });
        call.on('error', () => undefined);
        call.end(toToolCall('execute', { code: 'wait' }));
        await vi.waitFor(() => expect(server.log()).toContain('run started'), 20_000);
        call.destroy();

        await vi.waitFor(() => expect(server.log()).toContain('run stopped'), 20_000);
        expect(server.log()).toMatch(/"sessionId":"gone","isCutOff":true/u);
      });
    });

    describe('how many programs run', () => {
      const jane = { authorization: 'Bearer sk-secret-jane' };
      const john = { authorization: 'Bearer sk-secret-john' };
      const countRuns = (server: IMcpHttpServer): number =>
        server.log().split('run started').length - 1;

      it('leaves one caller a place while another has more to do than there are places', async () => {
        const server = await start(['--max-code-runs=2']);
        const waits = [1, 2, 3].map(() =>
          sendToMcpServer(server, { headers: jane, body: wait }).catch(() => null),
        );
        await vi.waitFor(() => expect(countRuns(server)).toBe(1), 20_000);

        const { body } = await sendToMcpServer(server, { headers: john, body: retrieve });
        expect(body).toContain('owner:john');
        // After ten seconds, those that still wait are told so.
        const answers = await Promise.all([
          Promise.race(waits),
          new Promise((done) => setTimeout(done, 100)),
        ]);
        expect(answers[0]?.body).toMatch(/not run, because this server is busy/u);
        expect(countRuns(server)).toBe(1);
        await server.kill();
        await Promise.all(waits);
      });

      it('refuses at once when too many wait', async () => {
        const server = await start(['--max-code-runs=1']);
        const waits = [1, 2, 3, 4, 5].map(() =>
          sendToMcpServer(server, { headers: jane, body: wait }).catch(() => null),
        );
        await vi.waitFor(() => expect(countRuns(server)).toBe(1), 20_000);
        const startedAt = performance.now();
        const [first] = await Promise.all([
          Promise.race([...waits, sendToMcpServer(server, { headers: jane, body: wait })]),
        ]);

        expect(first?.body).toContain('busy');
        expect(performance.now() - startedAt).toBeLessThan(5000);
        await server.kill();
        await Promise.all(waits);
      });
    });

    describe('cancelling', () => {
      const cancel = JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 1, reason: 'gave up' },
      });

      it('stops the call that its caller cancels, and no call of another', async () => {
        const server = await start(['--max-code-runs=1']);
        const jane = { authorization: 'Bearer sk-secret-jane', 'mcp-session-id': 'one' };
        const call = sendToMcpServer(server, { headers: jane, body: wait });
        await vi.waitFor(() => expect(server.log()).toContain('run started'), 20_000);

        for (const other of [
          { ...jane, authorization: 'Bearer sk-secret-john' },
          { ...jane, 'mcp-session-id': 'two' },
          { 'mcp-session-id': 'one' },
        ]) {
          expect((await sendToMcpServer(server, { headers: other, body: cancel })).status).toBe(
            202,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(server.log()).not.toContain('run stopped');

        expect((await sendToMcpServer(server, { headers: jane, body: cancel })).status).toBe(202);
        await vi.waitFor(() => expect(server.log()).toContain('run stopped'), 5000);
        expect((await call).body).not.toContain('result');
        // Its place is free again.
        const next = await sendToMcpServer(server, { headers: jane, body: retrieve });
        expect(next.body).toContain('owner:jane');
      });

      it('sends no further request once the official client gives up', async () => {
        const server = await start([], suite.environment(), { isSandboxReal: true });
        const client = await connectMcpClient(server.url, { 'x-acme-api-key': 'sk-secret-jane' });
        try {
          const code =
            "async function run(client) { while (true) await client.accounts.retrieve('1'); }";
          const giveUp = new AbortController();
          const call = client
            .callTool({ name: 'execute', arguments: { code } }, { signal: giveUp.signal })
            .catch(() => 'gave up');
          await vi.waitFor(() => expect(suite.api().requests.length).toBeGreaterThan(3), 60_000);
          giveUp.abort();
          expect(await call).toBe('gave up');
          await new Promise((resolve) => setTimeout(resolve, 1000));
          const { length } = suite.api().requests;
          await new Promise((resolve) => setTimeout(resolve, 1000));
          expect(suite.api().requests).toHaveLength(length);
        } finally {
          await client.close();
        }
      });
    });

    describe('stopping', () => {
      it('cuts off what still runs after a while', async () => {
        const server = await start([], suite.environment(), { limits: { stopMilliseconds: 500 } });
        const running = sendToMcpServer(server, { body: wait }).catch(() => null);
        await vi.waitFor(() => expect(server.log()).toContain('run started'), 20_000);
        server.requestStop();

        expect(await server.waitForExit()).toBe(0);
        expect(await running).toBeNull();
      });

      it('lets a running call end, takes no other, and exits with 0', async () => {
        const server = await start([], suite.environment(), { isSandboxReal: true });
        const code =
          "async function run(client) { await new Promise((done) => setTimeout(done, 3000)); return (await client.accounts.retrieve('1')).name; }";
        const running = sendToMcpServer(server, { body: toToolCall('execute', { code }) });
        // Its headers arrive before the run does its work.
        await new Promise((resolve) => setTimeout(resolve, 1500));
        server.requestStop();
        await vi.waitFor(() => expect(server.log()).toContain('Stopping'), 20_000);

        await expect(sendToMcpServer(server, { body: listTools })).rejects.toThrow();
        expect((await running).body).toContain('owner:operator');
        expect(await server.waitForExit()).toBe(0);
      });

      it('cuts a running call off when it is stopped twice', async () => {
        const server = await start();
        const running = sendToMcpServer(server, {
          body: toToolCall('execute', { code: 'wait' }),
        }).catch(() => null);
        await vi.waitFor(() => expect(server.log()).toContain('run started'), 20_000);
        server.requestStop();
        await vi.waitFor(() => expect(server.log()).toContain('Stopping'), 20_000);
        server.requestStop();

        expect(await server.waitForExit()).toBe(0);
        expect(server.log()).toContain('run stopped');
        await running;
      });
    });

    it('listens on a socket, or a named pipe on Windows', async () => {
      const isWindows = process.platform === 'win32';
      const socketPath = isWindows
        ? String.raw`\\.\pipe\stainlex-mcp-http-test`
        : join(suite.scratchRoot, 's.sock');
      const server = await start([`--socket=${socketPath}`]);

      expect(server.log()).toContain('Listening on the socket');
      const answer = await sendToMcpServer({ port: 0, socketPath }, { body: listTools });
      expect(answer.status).toBe(200);
    });

    it.skipIf(process.platform === 'win32')(
      'takes over the socket file of a server that crashed, never one that answers or another file',
      async () => {
        const socketPath = join(suite.scratchRoot, 'left.sock');
        const options = [`--socket=${socketPath}`];
        await (await start(options)).kill();
        expect(existsSync(socketPath)).toBe(true);
        await start(options);
        const answer = await sendToMcpServer({ port: 0, socketPath }, { body: listTools });
        expect(answer.status).toBe(200);

        await expect(start(options)).rejects.toThrow(/EADDRINUSE/u);
        const filePath = join(suite.scratchRoot, 'notes.txt');
        writeFileSync(filePath, 'mine');
        await expect(start([`--socket=${filePath}`])).rejects.toThrow(/EADDRINUSE/u);
        expect(readFileSync(filePath, 'utf8')).toBe('mine');
      },
    );

    it.skipIf(process.platform !== 'win32')('says that Windows has no socket files', async () => {
      const args = ['dist/index.js', '--transport=http', '--socket=mcp.sock'];
      const { exitCode, stderr } = await runTool(process.execPath, args, serverDirectory);

      expect(exitCode).toBe(1);
      expect(stderr).toMatch(/--socket: Windows has named pipes/u);
    });

    it('does not start on a port that is taken', async () => {
      const { port } = await start();
      const args = ['dist/index.js', '--transport=http', `--port=${String(port)}`];
      const { exitCode, stderr } = await runTool(process.execPath, args, serverDirectory);

      expect(exitCode).toBe(1);
      expect(stderr).toMatch(/could not start.*EADDRINUSE/u);
      expect(stderr.trimEnd().split('\n')).toHaveLength(1);
    });
  },
);
