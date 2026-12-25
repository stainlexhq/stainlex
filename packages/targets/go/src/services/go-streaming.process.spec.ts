import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const execFileText = promisify(execFile);
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** One scripted response: its media type, the chunks sent, and whether it is then held open. */
interface IStreamScript {
  /** The `content-type` header. */
  contentType: string;
  /** The body, sent one chunk at a time. */
  chunks: string[];
  /** Whether the response is held open after the last chunk, so only a client that closes ends it. */
  isHeldOpen?: boolean;
  /** How long the server waits before each chunk after the first, so a client that closes early is seen. */
  chunkDelayMs?: number;
}

/** One request the scripted server received, and how its response ended. */
interface IStreamRequest {
  /** `<METHOD> <path>`. */
  target: string;
  /** Its `Accept` header. */
  accept: string;
  /** Its body. */
  body: string;
  /** `finished` once the whole response is sent, `closedByClient` when the client closes first. */
  responseEnd: string;
}

describe('Go streaming on v2: the on_event handlers, the dual-mode switch and JSON Lines (M5b task 456)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter, goConformanceDriver } = createGoModule(modelNamingService);
  const scripts: IStreamScript[] = [];
  const received: IStreamRequest[] = [];
  let root: string;
  let server: Server;
  let serverOrigin: string;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-streaming-'));
    server = createServer((request: IncomingMessage, response: ServerResponse) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
      request.on('end', () => {
        const entry: IStreamRequest = {
          target: `${request.method ?? ''} ${request.url ?? ''}`,
          accept: request.headers.accept ?? '',
          body,
          responseEnd: 'open',
        };
        received.push(entry);
        response.on('finish', () => (entry.responseEnd = 'finished'));
        response.on('close', () => {
          entry.responseEnd = entry.responseEnd === 'finished' ? 'finished' : 'closedByClient';
        });
        const script = scripts.shift() ?? { contentType: 'text/plain', chunks: ['no script'] };
        response.setHeader('content-type', script.contentType);
        void writeScript(response, script);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    serverOrigin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Writes a streaming fixture's v2 SDK and its driver, compiles the driver, and checks the SDK is
   * gofmt-clean and vets.
   *
   * @param fixture - the shared conformance fixture.
   * @returns the fixture root.
   */
  async function buildDriver(fixture: string): Promise<string> {
    const source = join(repositoryRoot, 'packages/conformance/fixtures', fixture);
    const fixtureDirectory = join(root, `${fixture}-fixture`);
    mkdirSync(fixtureDirectory);
    copyFileSync(join(source, 'openapi.yml'), join(fixtureDirectory, 'openapi.yml'));
    writeFileSync(
      join(fixtureDirectory, 'stainless.yml'),
      readFileSync(join(source, 'stainless.yml'), 'utf8').replace(
        /typescript: \{[^}]*\}/,
        'go: { package_name: conformance, options: { go_module_path_override: conformance.invalid/acme-go, enable_v2: true } }',
      ),
    );
    const model = await buildFixtureModel(fixtureDirectory, ['go']);
    const directory = join(root, fixture);
    const sdkDirectory = join(directory, goConformanceDriver.sdkDirectoryName);
    writeTree(sdkDirectory, await goWriter.write(model, context));
    writeTree(directory, goConformanceDriver.files(model));
    for (const { args, env = [] } of goConformanceDriver.prepareCommands()) {
      await runGoOffline(
        directory,
        args,
        Object.fromEntries(env.map(({ name, value }) => [name, value])),
      );
    }
    expect(listUnformattedGoFiles(toolchain, sdkDirectory)).toEqual([]);
    await expect(runGoOffline(sdkDirectory, ['vet', './...'])).resolves.toBeTypeOf('string');
    return directory;
  }

  /**
   * Runs the built driver on some calls, then waits for the server to see every response end.
   *
   * @param directory - the fixture root.
   * @param calls - the driver's calls.
   * @returns the report.
   */
  async function runDriver(directory: string, calls: object[]): Promise<Record<string, unknown>> {
    const inputPath = join(directory, 'input.json');
    const reportPath = join(directory, 'report.json');
    writeFileSync(
      inputPath,
      JSON.stringify({
        serverOrigin,
        fixtureHostSuffix: '.conformance.invalid',
        clientOptions: {},
        calls,
      }),
    );
    const { command, args } = goConformanceDriver.runCommand(directory);
    await execFileText(command, [...args, inputPath, reportPath], { timeout: 60_000 });
    for (
      let attempt = 0;
      attempt < 50 && received.some(({ responseEnd }) => responseEnd === 'open');
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return JSON.parse(readFileSync(reportPath, 'utf8')) as Record<string, unknown>;
  }

  it(
    'runs each SSE handler kind of streaming-handlers: continue, unmatched, a null event type, done (drains), error, error_property and break (closes)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const directory = await buildDriver('streaming-handlers');
      const sse = 'text/event-stream';
      scripts.length = 0;
      received.length = 0;
      scripts.push(
        {
          contentType: sse,
          chunks: [
            'event: message\ndata: {"n":1}\n\n',
            'event: ping\ndata: {"n":0}\n\n',
            'event: unknown\ndata: {"n":9}\n\n',
            'data: {"n":2,"error":false}\n\n',
            'data: [DONE]\n\n',
            'event: message\ndata: {"n":3}\n\n',
          ],
          chunkDelayMs: 30,
        },
        { contentType: sse, chunks: ['event: error\ndata: {"message":"overloaded"}\n\n'] },
        {
          contentType: sse,
          chunks: [
            'event: message\ndata: {"n":1,"error":null}\n\n',
            'event: message\ndata: {"error":{"message":"x"}}\n\n',
          ],
        },
        {
          contentType: sse,
          chunks: [
            'event: message\ndata: {"n":1}\n\n',
            'event: stop\ndata: {}\n\n',
            'event: message\ndata: {"n":2}\n\n',
          ],
          chunkDelayMs: 30,
        },
      );

      const report = await runDriver(directory, [
        { target: 'events.stream', mode: 'consumeStream' },
        { target: 'events.stream', mode: 'consumeStream' },
        { target: 'events.stream', mode: 'consumeStream' },
        { target: 'events.stream', mode: 'consumeStream' },
        { target: 'events.stream', mode: 'await' },
      ]);

      expect(report).toMatchObject({
        faults: [
          'call 4: the Go driver runs events.stream only in the consumeStream mode, as its call streams',
        ],
        outcomes: [
          { result: [{ n: 1 }, { n: 2, error: false }] },
          {
            error: {
              kind: 'client',
              message: 'received error while streaming: {"message":"overloaded"}\n',
            },
          },
          { error: { kind: 'client', message: 'received error while streaming: {"message":"x"}' } },
          { result: [{ n: 1 }] },
          {},
        ],
      });
      expect(
        received.map(({ target, accept, responseEnd }) => ({ target, accept, responseEnd })),
      ).toEqual([
        { target: 'GET /events', accept: sse, responseEnd: 'finished' },
        { target: 'GET /events', accept: sse, responseEnd: 'finished' },
        { target: 'GET /events', accept: sse, responseEnd: 'finished' },
        { target: 'GET /events', accept: sse, responseEnd: 'closedByClient' },
      ]);
    },
  );

  it(
    'sends the dual-mode switch only on NewStreaming, skips an event with no data, reads JSON Lines across chunks and closes a stream the caller leaves',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const directory = await buildDriver('streaming');
      const sse = 'text/event-stream';
      scripts.length = 0;
      received.length = 0;
      scripts.push(
        { contentType: 'application/json', chunks: ['{"id":"msg_1","text":"hello"}'] },
        {
          contentType: sse,
          chunks: [
            ': a comment\n\n',
            'id: e1\nretry: 10\ndata: {"n":\ndata: 1}\n\n',
            'data: [DONE]\n\n',
          ],
        },
        { contentType: sse, chunks: ['data: {"n":1}\n\n', 'data: {"n":2}\n\n'], isHeldOpen: true },
        { contentType: 'application/x-jsonl', chunks: ['{"id":1}\n{"id"', ':2}\n\n{"id":3}\n'] },
      );

      const report = await runDriver(directory, [
        { target: 'messages.create', args: { model: 'm1', stream: false }, mode: 'await' },
        { target: 'messages.create', args: { model: 'm1', stream: true }, mode: 'consumeStream' },
        {
          target: 'messages.create',
          args: { model: 'm1', stream: true },
          mode: 'consumeStream',
          breakAfter: 1,
        },
        { target: 'batches.results', args: { batch_id: 'b1' }, mode: 'consumeStream' },
      ]);

      expect(report).toMatchObject({
        faults: [],
        outcomes: [
          { result: { id: 'msg_1', text: 'hello' } },
          { result: [{ n: 1 }] },
          { result: [{ n: 1 }] },
          { result: [{ id: 1 }, { id: 2 }, { id: 3 }] },
        ],
      });
      expect(
        received.map(({ target, accept, body, responseEnd }) => ({
          target,
          accept,
          body,
          responseEnd,
        })),
      ).toEqual([
        {
          target: 'POST /messages',
          accept: 'application/json',
          body: '{"model":"m1"}',
          responseEnd: 'finished',
        },
        {
          target: 'POST /messages',
          accept: 'application/json',
          body: '{"model":"m1","stream":true}',
          responseEnd: 'finished',
        },
        {
          target: 'POST /messages',
          accept: 'application/json',
          body: '{"model":"m1","stream":true}',
          responseEnd: 'closedByClient',
        },
        {
          target: 'GET /batches/b1/results',
          accept: 'application/x-jsonl',
          body: '',
          responseEnd: 'finished',
        },
      ]);
    },
  );
});

/**
 * Sends a script's chunks, waiting `chunkDelayMs` before each after the first, and ends the response
 * unless it is held open or the client has closed it.
 *
 * @param response - the response.
 * @param script - the script.
 */
async function writeScript(response: ServerResponse, script: IStreamScript): Promise<void> {
  for (const [index, chunk] of script.chunks.entries()) {
    if (index > 0 && script.chunkDelayMs !== undefined) {
      await new Promise((resolve) => setTimeout(resolve, script.chunkDelayMs));
    }
    if (response.destroyed) {
      return;
    }
    response.write(chunk);
  }
  if (script.isHeldOpen !== true) {
    response.end();
  }
}

/**
 * Writes files under a directory.
 *
 * @param directory - the root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}
