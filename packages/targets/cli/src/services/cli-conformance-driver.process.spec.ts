import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { JsonValue } from '@stainlex/config';
import { CliBodyInput, type ICliCommandMap, type ICliFlagEntry } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { EnvService } from '../../../../core/src/index.js';
import { runGoOffline } from '../../../go/test/go-process.js';
import { cliBuiltBinaryName, cliDriverBinaryName } from '../constants/cli-target.constant.js';

/** One call of a scenario, as the driver reads it. */
type DriverCall = Record<string, JsonValue>;

/** What the driver wrote to its report file. */
interface IStubDriverReport {
  /** One per call. */
  outcomes: Array<Record<string, JsonValue>>;
  /** The origins asked for. */
  requestedOrigins: string[];
  /** The origins refused. */
  refusedOrigins: string[];
  /** The faults. */
  faults: string[];
  /** The log lines. */
  logs: string[];
}

const packageDirectory = fileURLToPath(new URL('../../', import.meta.url));

/** A request flag of the stub's commands. */
const toFlag = (argument: string, fields: Partial<ICliFlagEntry> = {}): ICliFlagEntry => ({
  argument,
  flag: `--${argument}`,
  isInBody: false,
  isWholeBody: false,
  isFile: false,
  ...fields,
});

const commandMap: ICliCommandMap = {
  binaryName: 'stub',
  clientFlags: [{ option: 'api_key', flag: '--api-key' }],
  commands: [
    'echo',
    'crash',
    'note',
    'logged',
    'fail',
    'half',
    'stubborn',
    'hang',
    'lines',
    'download',
    'fetch',
  ].map((name) => ({
    target: name,
    commandPath: [name],
    flags: [
      toFlag('text'),
      toFlag('url'),
      toFlag('name', { isInBody: true }),
      toFlag('tags', { isInBody: true }),
      toFlag('body', { isInBody: true, isWholeBody: true }),
      toFlag('file', { isInBody: true, isFile: true }),
    ],
    bodyInput: CliBodyInput.stdin,
    streamArgument: 'stream',
  })),
};

describe('the CLI conformance driver, on a stand-in for the CLI (M10 task 818)', () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-cli-driver-'));
  const pidPath = join(root, 'pid');
  let server: Server;
  let serverOrigin: string;

  /** Runs the driver on some calls. */
  async function runDriver(
    calls: readonly DriverCall[],
    input: Record<string, JsonValue> = {},
  ): Promise<IStubDriverReport> {
    const inputPath = join(root, 'input.json');
    const reportPath = join(root, 'report.json');
    writeFileSync(
      inputPath,
      JSON.stringify({
        serverOrigin,
        fixtureHostSuffix: '.conformance.invalid',
        clientOptions: {},
        calls: calls.map((call) => ({ mode: 'await', ...call })),
        ...input,
      }),
    );
    rmSync(reportPath, { force: true });
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(join(root, 'build', cliDriverBinaryName), [inputPath, reportPath], {
        env: new EnvService().resolveChildEnvironment({ STUB_PID_FILE: pidPath }),
        stdio: 'ignore',
      });
      child.on('error', reject);
      child.on('exit', resolve);
    });
    expect(exitCode).toBe(0);
    return JSON.parse(readFileSync(reportPath, 'utf8')) as IStubDriverReport;
  }

  /** Whether the stand-in the driver started last still runs. */
  function isCliRunning(): boolean {
    try {
      process.kill(Number(readFileSync(pidPath, 'utf8')), 0);
      return true;
    } catch {
      return false;
    }
  }

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ path: request.url ?? '', host: request.headers.host ?? '' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    serverOrigin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

    const driverDirectory = join(root, 'conformance');
    const stubDirectory = join(root, 'stub');
    cpSync(join(packageDirectory, 'conformance'), driverDirectory, { recursive: true });
    writeFileSync(join(driverDirectory, 'cli-command-map.json'), JSON.stringify(commandMap));
    writeFileSync(join(driverDirectory, 'go.mod'), 'module stainlex.invalid/driver\n\ngo 1.24.4\n');
    mkdirSync(stubDirectory);
    cpSync(
      join(packageDirectory, 'test', 'conformance-cli-stub.go.txt'),
      join(stubDirectory, 'main.go'),
    );
    writeFileSync(join(stubDirectory, 'go.mod'), 'module stainlex.invalid/stub\n\ngo 1.24.4\n');
    await runGoOffline(driverDirectory, ['vet', '.']);
    await runGoOffline(driverDirectory, ['build', '-o', `../build/${cliDriverBinaryName}`, '.']);
    await runGoOffline(stubDirectory, ['build', '-o', `../build/${cliBuiltBinaryName}`, '.']);
  }, goColdBuildTimeoutMs);

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('passes options and arguments as flags, and the body on standard input', async () => {
    const { faults, outcomes } = await runDriver(
      [
        { target: 'echo', args: { text: 'a b', name: '1.0', tags: ['x'], stream: true } },
        { target: 'echo', args: { body: [1, 2], file: { $file: { path: '/f.bin' } } } },
        { target: 'echo' },
      ],
      { clientOptions: { api_key: 'k' } },
    );

    expect(faults).toEqual([]);
    expect(outcomes).toEqual([
      {
        result: {
          args: ['--format=json', '--api-key=k', 'echo', '--text=a b'],
          stdin: '{"name":"1.0","tags":["x"]}',
        },
      },
      {
        result: { args: ['--format=json', '--api-key=k', 'echo', '--file=/f.bin'], stdin: '[1,2]' },
      },
      { result: { args: ['--format=json', '--api-key=k', 'echo'], stdin: '' } },
    ]);
  });

  it('reports what has no flag, no mode or no command, and never skips it', async () => {
    const { faults, outcomes } = await runDriver([
      { target: 'echo', args: { unknown: 1 } },
      { target: 'echo', args: { stream: false } },
      { target: 'echo', requestOptions: { timeout: 200 } },
      { target: 'echo', mode: 'pages' },
      { target: 'echo', concurrency: 2 },
      { target: 'post' },
    ]);
    const { faults: optionFaults } = await runDriver([{ target: 'echo' }], {
      clientOptions: { max_retries: 0 },
    });

    expect(faults).toEqual([
      'call 0: the CLI has no flag for the argument unknown',
      'call 1: the command always streams, so it cannot send stream as false',
      'call 2: the CLI has no flag for the request option timeout',
      'call 3: the CLI driver does not run the pages mode',
      'call 4: call: the CLI driver does not support concurrency',
    ]);
    expect(outcomes[5]).toEqual({ missing: true });
    expect(optionFaults).toEqual(['call 0: the CLI has no flag for the client option max_retries']);
  });

  it('reads the kind of an error from what the CLI prints', async () => {
    const url = 'https://api.conformance.invalid/a';
    const texts = [
      `GET "${url}": 404 Not Found\n{\n  "message": "none"\n}\n`,
      `Get "${url}": EOF\n`,
      `Get "${url}": context deadline exceeded\n`,
      'Required flag "id" not set\n',
    ];

    const { faults, outcomes } = await runDriver(
      texts.map((text) => ({ target: 'fail', args: { text } })),
    );

    expect(faults).toEqual([]);
    expect(outcomes.map(({ error }) => error)).toMatchObject([
      { kind: 'status', status: 404, errorClass: 'api', message: texts[0]?.trimEnd() },
      { kind: 'connection', status: null, errorClass: null },
      { kind: 'timeout' },
      { kind: 'client', message: 'Required flag "id" not set' },
    ]);
  });

  it('reports a crash, or a message beside a success, as a fault', async () => {
    const { faults } = await runDriver([{ target: 'crash' }, { target: 'note' }]);

    expect(faults).toHaveLength(2);
    expect(faults[0]).toContain(
      'call 0: the CLI ended with exit code 2: panic: a fault of the CLI',
    );
    expect(faults[1]).toContain('call 1: the CLI succeeded, but wrote to standard error: Note:');
  });

  it('reads the status and headers of a response from the debug log', async () => {
    const { faults, outcomes } = await runDriver([{ target: 'logged', mode: 'withResponse' }]);

    expect(faults).toEqual([]);
    expect(outcomes).toEqual([
      { result: {}, response: { status: 201, headers: { 'x-request-id': 'req_1' } } },
    ]);
  });

  it('interrupts a command, and leaves no process', async () => {
    const { faults, outcomes } = await runDriver([
      { target: 'hang', mode: 'abortAfterMs', abortAfterMs: 200 },
    ]);

    expect(faults).toEqual([]);
    expect(outcomes).toMatchObject([{ error: { kind: 'abort' } }]);
    expect(isCliRunning()).toBe(false);
  });

  // Windows has no signal to send, so the driver ends the command there.
  it.skipIf(process.platform === 'win32')(
    'reports a command that ignores the interrupt as a fault',
    async () => {
      const { faults } = await runDriver([
        { target: 'stubborn', mode: 'abortAfterMs', abortAfterMs: 200 },
      ]);

      expect(faults).toEqual(['call 0: the CLI ignored the interrupt and ended with exit code 0']);
    },
  );

  it('reports what a failed command printed on standard output as a fault', async () => {
    const { faults } = await runDriver([{ target: 'half' }]);

    expect(faults).toEqual(['call 0: the CLI failed, but wrote to standard output: {"id":']);
  });

  it('stops reading as head does, and the command ends', async () => {
    const { faults, outcomes } = await runDriver([
      { target: 'lines', mode: 'consumeStream', breakAfter: 2 },
    ]);

    expect(faults).toEqual([]);
    expect(outcomes).toEqual([{ result: [1, 2] }]);
    expect(isCliRunning()).toBe(false);
  });

  it('saves a whole download with --output, and reads the start of one from standard output', async () => {
    const { faults, outcomes } = await runDriver([
      { target: 'download', mode: 'downloadToFile' },
      { target: 'download', mode: 'downloadToFile', readBytes: 4 },
    ]);

    expect(faults).toEqual([]);
    expect(outcomes).toEqual([
      {
        result: {
          bytesWritten: 10,
          sha256: '84d89877f0d4041efb6bf91a16f0248f2fd573e6af05c19f96bedb9f882f7882',
        },
      },
      {
        result: {
          bytesWritten: 4,
          sha256: '1be2e452b46d7a0d9656bbb1f768e8248eba1b75baed65f5d99eafa948899a6a',
        },
      },
    ]);
    expect(isCliRunning()).toBe(false);
  });

  it('carries an https request to the scripted server, and refuses any other host', async () => {
    const { faults, outcomes, refusedOrigins, requestedOrigins } = await runDriver([
      { target: 'fetch', args: { url: 'https://api.conformance.invalid/a?b=1' } },
      { target: 'fetch', args: { url: 'https://example.com/' } },
    ]);

    expect(faults).toEqual([]);
    expect(outcomes).toMatchObject([
      { result: { path: '/a?b=1', host: 'api.conformance.invalid' } },
      { error: { kind: 'connection' } },
    ]);
    expect(requestedOrigins).toEqual(['https://api.conformance.invalid', 'https://example.com']);
    expect(refusedOrigins).toEqual(['https://example.com']);
  });
});
