import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { GoSurface } from '@stainlex/target-go/naming';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import {
  buildCommandsModel,
  compileCli,
  type ICliRun,
  type ICompiledCli,
} from '../../test/commands-cli.js';

/** One request the scripted server received. */
interface IReceivedRequest {
  /** `<METHOD> <path and query>`. */
  target: string;
  /** Its headers. */
  headers: IncomingMessage['headers'];
  /** Its body. */
  body: string;
}

/** The two pages of orders, by cursor. */
const pages: Readonly<Record<string, string>> = {
  '': '{"data":[{"id":"o1","extra":1},{"id":"o2"}],"next_cursor":"c2","has_more":true}',
  c2: '{"data":[{"id":"o3"}],"next_cursor":"","has_more":false}',
};

describe.each([GoSurface.v1, GoSurface.v2])(
  'the generated commands, compiled and run on the %s Go SDK (M10 task 806)',
  (surface) => {
    const received: IReceivedRequest[] = [];
    let server: Server;
    let origin: string;
    let isStreamHeld = false;
    let finishStream = (): void => undefined;
    let cli: ICompiledCli | undefined;

    /** The compiled CLI. */
    function requireCli(): ICompiledCli {
      if (cli === undefined) {
        throw new Error('the CLI was not compiled');
      }
      return cli;
    }

    /** Runs the CLI against the scripted server. */
    const run = (...args: string[]): Promise<ICliRun> =>
      requireCli().run(['--base-url', origin, '--api-key', 'secret', ...args]);

    beforeAll(async () => {
      server = createServer((request: IncomingMessage, response: ServerResponse) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
          const target = `${request.method ?? ''} ${request.url ?? ''}`;
          received.push({
            target,
            headers: request.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
          if (request.method === 'DELETE' || target.endsWith('/labels')) {
            response.statusCode = 204;
            response.end();
            return;
          }
          if (target.startsWith('GET /files/')) {
            response.end('file bytes');
            return;
          }
          if (target.includes(' /messages')) {
            response.setHeader('content-type', 'text/event-stream');
            const toEvent = (text: string): string =>
              `data: ${JSON.stringify(target.endsWith('/logs') ? text : { delta: text })}`;
            response.write(`${toEvent('one')}\n\n`);
            // The second event waits for the test that asks for it.
            finishStream = (): void => {
              response.end(`${toEvent('two')}\n\n`);
            };
            if (!isStreamHeld) {
              finishStream();
            }
            return;
          }
          response.setHeader('content-type', 'application/json');
          const { pathname, searchParams } = new URL(request.url ?? '', 'http://localhost');
          const isPage = request.method === 'GET' && pathname === '/orders';
          response.end(
            isPage
              ? (pages[searchParams.get('after') ?? ''] ?? pages[''])
              : '{"id":"o1","extra":{"kept":true}}',
          );
        });
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
      cli = await compileCli(await buildCommandsModel(surface));
    }, goColdBuildTimeoutMs);

    afterAll(async () => {
      cli?.remove();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('compiles against the v1 and the v2 Go SDK of one spec', async () => {
      expect(requireCli().unformattedFiles).toEqual([]);
      expect(await run('orders', 'retrieve', '--order-id', 'o1')).toEqual({
        exitCode: 0,
        stdout: '{\n  "id": "o1",\n  "extra": {\n    "kept": true\n  }\n}\n',
        stderr: '',
      });
      expect(received.at(-1)?.headers.authorization).toBe('Bearer secret');
    });

    it('writes a go.mod and a go.sum that go mod tidy keeps as they are', async () => {
      expect(await requireCli().findTidyDifference()).toBe('');
    });

    it.runIf(process.platform === 'linux')(
      'writes nothing to a terminal before its output, and waits for no answer (R55)',
      async () => {
        expect(await requireCli().runOnSilentTerminal()).toContain(
          '--- PASS: TestTheCLIAsksTheTerminalNothing',
        );
      },
      goColdBuildTimeoutMs,
    );

    it('sends each flag where its parameter travels', async () => {
      await run(
        ...['orders', 'create', '--name', 'n', '--address', '{street: s}', '--address.city', 'c'],
        ...['--quantity', '2', '--gift', '--tags', 'a', '--tags', 'b', '--labels.text', 't'],
      );
      expect(received.at(-1)?.target).toBe('POST /orders');
      expect(JSON.parse(received.at(-1)?.body ?? '')).toEqual({
        name: 'n',
        address: { street: 's', city: 'c' },
        quantity: 2,
        gift: true,
        tags: ['a', 'b'],
        labels: [{ text: 't' }],
      });

      await run('orders', 'update', 'o1', '--idempotency-key', 'k', '--name', 'n');
      expect(received.at(-1)).toMatchObject({ target: 'PATCH /orders/o1', body: '{"name":"n"}' });
      expect(received.at(-1)?.headers['idempotency-key']).toBe('k');
      expect(received.at(-1)?.headers['content-type']).toBe('application/merge-patch+json');

      await run('orders', 'set-labels', 'o1', '--labels.text', 'a', '--labels.text', 'b');
      expect(received.at(-1)).toMatchObject({
        target: 'PUT /orders/o1/labels',
        body: '[{"text":"a"},{"text":"b"}]',
      });
    });

    it('sends a required query parameter once, on each surface', async () => {
      await run('orders', 'search', '--q', 'a b', '--size', '3', '--states', 'x', '--states', 'y');

      expect(received.at(-1)?.target).toBe('GET /orders/search?q=a+b&size=3&states=x&states=y');
    });

    it('adds one element to a list inside an object for each use of its flag', async () => {
      const lines = ['--address.lines', 'a', '--address.lines', '[b, c]'];
      await run('orders', 'create', '--name', 'n', '--address.city', 'c', ...lines);

      expect(JSON.parse(received.at(-1)?.body ?? '')).toEqual({
        name: 'n',
        address: { city: 'c', lines: ['a', '[b, c]'] },
      });
    });

    it('sends a number exactly as it is typed, and refuses text that is none', async () => {
      const amount = '123456789012345678.10';
      const search = ['orders', 'search', '--q', 'a', '--size', '3', '--states', 'x'];
      await run(...search, '--least', amount);
      expect(received.at(-1)?.target).toContain(`least=${amount}`);

      const create = ['orders', 'create', '--name', 'n', '--address.city', 'c', '--weight'];
      await run(...create, amount);
      expect(received.at(-1)?.body).toContain(`"weight":${amount}`);

      const count = received.length;
      const refused = await run(...create, 'heavy');
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain('not a number');
      expect(received).toHaveLength(count);
    });

    it('sends a piped fraction with all its digits', async () => {
      const piped = '{"name":"n","address":{"city":"c"},"weight":0.12345678901234567890}';
      await requireCli().run(['--base-url', origin, 'orders', 'create'], piped);
      expect(received.at(-1)?.body).toContain('"weight":0.12345678901234567890');

      await requireCli().run(
        ['--base-url', origin, 'orders', 'search'],
        '{q: a, size: 3, states: [x], least: 1.10}',
      );
      expect(received.at(-1)?.target).toContain('least=1.10');
    });

    it('does not hang on an open and silent standard input, and changes nothing by a guess', async () => {
      const start = (...args: string[]): ChildProcessWithoutNullStreams =>
        spawn(requireCli().binary, ['--base-url', origin, '--api-key', 'secret', ...args]);
      const readNote = async ({ stderr }: ChildProcessWithoutNullStreams): Promise<string> =>
        String(await once(createInterface({ input: stderr }), 'line'));

      const reading = start('orders', 'retrieve', '--order-id', 'o1');
      const hasEnded = once(reading, 'exit');
      expect(await readNote(reading)).toContain('runs without piped data');
      expect(await hasEnded).toEqual([0, null]);
      expect(received.at(-1)?.target).toBe('GET /orders/o1');

      const count = received.length;
      const changing = start('orders', 'delete', 'o9');
      expect(await readNote(changing)).toContain('Waiting for data on standard input');
      expect(received).toHaveLength(count);
      changing.stdin.end();
      expect(await once(changing, 'exit')).toEqual([0, null]);
      expect(received.at(-1)?.target).toBe('DELETE /orders/o9');
    });

    it('takes a data alias inside an object typed on the command line', async () => {
      await run('orders', 'create', '--name', 'n', '--address', '{road: s, city: c}');

      expect(JSON.parse(received.at(-1)?.body ?? '')).toEqual({
        name: 'n',
        address: { street: 's', city: 'c' },
      });
    });

    it.runIf(surface === GoSurface.v2)(
      'sends null for a nullable list, and the text null when it is quoted',
      async () => {
        await run('v2-only', 'set-nicknames', 'o1', '--nicknames', 'null');
        expect(received.at(-1)?.body).toBe('{"nicknames":null}');

        await run('v2-only', 'set-nicknames', 'o1', '--nicknames', '"null"');
        expect(received.at(-1)?.body).toBe('{"nicknames":["null"]}');
      },
    );

    it('refuses an extra piped field only where the spec does (R52)', async () => {
      const piped = JSON.stringify({ text: 't', name: 'n', address: { city: 'c' }, other: 1 });
      const refused = await requireCli().run(
        ['--base-url', origin, 'orders:notes', 'create', 'o1'],
        piped,
      );
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain('a key that is not a parameter of this command');
    });

    it('shows no control character, and no default it does not send, in help', async () => {
      const { stdout } = await run('orders', 'create', '--help');
      expect(stdout).toContain('A note.[31m Red');
      expect(stdout).not.toMatch(/[^\P{Cc}\r\n\t]/u);
      expect(stdout).not.toContain('(default');
    });

    it('marks required flags and lists allowed values, in help, the man page and completion (R82)', async () => {
      const cli = requireCli();
      const create = (await cli.run(['orders', 'create', '--help'])).stdout;
      expect(create).toMatch(/--name string +\(required\) /u);
      expect(create).toMatch(/--address\.city string +\(required in --address\) /u);
      expect(create).not.toMatch(/--address\.street string +\(required/u);
      const values = '(each one of: open, paid)';
      expect((await cli.run(['orders', 'list', '--help'])).stdout).toContain(values);

      const manDirectory = join(cli.directory, 'man-r82');
      await cli.run(['@manpages', '--text', '-o', manDirectory]);
      const page = readFileSync(join(manDirectory, 'man1/acme.1'), 'utf8');
      expect(page).toContain(values);
      expect(page).toContain('(required in --address)');

      const complete = async (...words: readonly string[]): Promise<string> =>
        (await cli.run(['__complete', 'orders', ...words])).stdout;
      expect(await complete('list', '--status', '')).toBe('words\nopen\t\npaid\t\n');
      expect(await complete('list', '--status=p')).toBe('words\n--status=paid\t\n');
      expect(await complete('create', '--name')).toContain('--name\t(required) ');
    });

    it('sends a value the spec does not list, with a warning', async () => {
      const { exitCode, stderr } = await run('orders', 'list', '--status', 'opne');

      expect(exitCode).toBe(0);
      expect(stderr).toBe(
        'Warning: --status got a value the API does not document: "opne" (each one of: open, paid). It is sent as it is.\n',
      );
      expect(received.at(-1)?.target).toContain('status=opne');
    });

    it('exits 3 for an unknown command, also when a flag follows it', async () => {
      const cli = requireCli();
      for (const args of [
        ['fils'],
        ['fils', 'create', '--file', 'a'],
        ['orders', 'creat', '--name', 'n'],
      ]) {
        const { exitCode, stderr, stdout } = await cli.run(args);
        expect({ exitCode, stdout }, args.join(' ')).toEqual({ exitCode: 3, stdout: '' });
        expect(stderr).toMatch(/^unknown command "/u);
      }
      expect((await cli.run(['orders', 'create', '--nme', 'n'])).exitCode).toBe(1);
    });

    it('fills the first path parameter from a positional argument', async () => {
      await run('orders', 'delete', 'o9');
      expect(received.at(-1)?.target).toBe('DELETE /orders/o9');

      const count = received.length;
      const extra = await run('orders', 'delete', '--order-id', 'o9', 'o8');
      expect(extra).toMatchObject({ exitCode: 1, stderr: 'unexpected arguments: ["o8"]\n' });
      const missing = await run('orders', 'delete');
      expect(missing.stderr).toContain('Required flag "order-id" not set');
      expect(received).toHaveLength(count);
    });

    it('calls AutoPaging unless the format is raw', async () => {
      const list = ['--format', 'jsonl', 'orders', 'list'];
      const items = await run(...list, '--status', 'open', '--status', 'paid');
      expect(items.stdout).toBe('{"id":"o1","extra":1}\n{"id":"o2"}\n{"id":"o3"}\n');
      expect(received.at(-1)?.target).toContain('after=c2');
      expect(received.at(-1)?.target).toContain('status=open&status=paid');

      expect((await run(...list, '--max-items', '1')).stdout).toBe('{"id":"o1","extra":1}\n');
      const count = received.length;
      expect((await run('orders', 'list', '--format', 'raw')).stdout).toBe(`${pages[''] ?? ''}\n`);
      expect(received).toHaveLength(count + 1);
    });

    it('keeps a parameter apart from the global flag it is named like', async () => {
      const output = await run(
        ...['--format', 'yaml', 'orders', 'create', '--name', 'n', '--address.city', 'c'],
        ...['--format', 'a4'],
      );

      expect(output.stdout).toBe('id: o1\nextra:\n  kept: true\n');
      expect(JSON.parse(received.at(-1)?.body ?? '')).toMatchObject({ format: 'a4' });
    });

    it('passes its generated tests (M10 task 809)', async () => {
      const output = await requireCli().runGeneratedTests(origin);

      expect(output).toMatch(/^ok\s/mu);
      expect(output).toContain('--- PASS: TestOrdersCreate/piping_data');
      expect(output).toContain('--- PASS: TestOrdersCreate/inner_flags');
      expect(output).not.toContain('SKIP');
    });

    it('uses the method format when --format is not given', async () => {
      expect((await run('orders', 'totals')).stdout).toBe('o1\n');
    });

    it('lets --format override cli.format, and --transform cli.filter', async () => {
      expect((await run('orders', 'totals', '--format', 'json')).stdout).toBe('"o1"\n');
      expect((await run('orders', 'totals', '--transform', 'extra')).stdout).toBe('kept: true\n');
    });

    it('sends a file as the whole body', async () => {
      const path = join(requireCli().directory, 'upload.bin');
      writeFileSync(path, 'raw bytes');
      await run('files', 'upload-raw', '--body', path);

      expect(received.at(-1)).toMatchObject({ target: 'POST /files/raw', body: 'raw bytes' });
      expect(received.at(-1)?.headers['content-type']).toBe('application/octet-stream');

      expect((await run('files', 'upload-raw', '--body', `@${path}`)).exitCode).toBe(0);
      expect(received.at(-1)?.body).toBe('raw bytes');
    });

    it.runIf(surface === GoSurface.v2)('adds --output to binary responses', async () => {
      const path = join(requireCli().directory, 'download.bin');

      expect((await run('v2-only', 'download', 'f1')).stdout).toBe('file bytes');
      expect((await run('v2-only', 'summary', 'f1')).stdout).toBe('file bytes');
      expect((await run('v2-only', 'download', 'f1', '-o', path)).stdout).toBe('');
      expect(readFileSync(path, 'utf8')).toBe('file bytes');
    });

    it.runIf(surface === GoSurface.v2)(
      'fills the path parameters v2 keeps in its params',
      async () => {
        await run('v2-only', 'retrieve', '7', '--order-id', 'o1');
        expect(received.at(-1)?.target).toBe('GET /orders/o1/items/7');
      },
    );

    it.runIf(surface === GoSurface.v2)('uploads a file in a multipart body', async () => {
      const path = join(requireCli().directory, 'part.txt');
      writeFileSync(path, 'part bytes');
      await run('v2-only', 'upload', '--file', path, '--purpose', 'p');

      expect(received.at(-1)?.headers['content-type']).toContain('multipart/form-data');
      expect(received.at(-1)?.body).toContain('part bytes');
    });

    it.runIf(surface === GoSurface.v2)(
      'prints each SSE event as one line as it arrives (M10 task 814)',
      async () => {
        isStreamHeld = true;
        const child = spawn(requireCli().binary, [
          ...['--base-url', origin, '--api-key', 'secret', 'messages', 'create', '--text', 't'],
        ]);
        child.stdin.end();
        const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();

        expect((await lines.next()).value).toBe('{"delta":"one"}');
        finishStream();
        isStreamHeld = false;
        expect((await lines.next()).value).toBe('{"delta":"two"}');
        expect((await lines.next()).done).toBe(true);
        expect(JSON.parse(received.at(-1)?.body ?? '')).toEqual({ text: 't', stream: true });
      },
    );

    it.runIf(surface === GoSurface.v2)('prints a plain text event as JSON text', async () => {
      expect((await run('messages', 'logs')).stdout).toBe('"one"\n"two"\n');
    });
  },
);
