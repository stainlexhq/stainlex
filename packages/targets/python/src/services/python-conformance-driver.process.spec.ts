import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { JsonValue } from '@stainlex/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService } from '../../../../core/src/index.js';
import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  installPython,
  installTimeoutMs,
  repositoryRoot,
  writeFiles,
} from '../../test/python-process.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';

const runFile = promisify(execFile);

/** One request the stand-in server saw. */
interface ISeenRequest {
  method: string;
  url: string;
  host: string;
  authorization: string;
  body: string;
}

/** The stand-in mode runs' outcomes, and the two digests they are checked against. */
interface IStandInOutcomes {
  sha: string[];
}

/** One call of a driver input, as a scenario states it. */
interface IDriverCallInput {
  target: string;
  args?: Record<string, JsonValue>;
  requestOptions?: Record<string, JsonValue>;
  mode: string;
  concurrency?: number;
  abortAfterMs?: number;
}

/** The parts of a driver report this spec reads. */
interface IReadReport {
  outcomes: JsonValue[];
  requestedOrigins: string[];
  refusedOrigins: string[];
  faults: string[];
}

/**
 * The stand-in for the scripted server: each request is recorded as its headers arrive; `GET
 * /cards/c1` and `POST /undocumented` answer at once, `GET /cards/gone` answers 404 with an
 * `x-request-id`, `GET /cards/hang` never answers.
 */
function answer(request: IncomingMessage, response: ServerResponse, seen: ISeenRequest[]): void {
  const seenRequest: ISeenRequest = {
    method: request.method ?? '',
    url: request.url ?? '',
    host: request.headers.host ?? '',
    authorization: request.headers.authorization ?? '',
    body: '',
  };
  seen.push(seenRequest);
  request.on('data', (chunk: Buffer) => {
    seenRequest.body += chunk.toString('utf8');
  });
  request.on('end', () => {
    if (request.url === '/cards/hang') {
      return;
    }
    if (request.url === '/cards/gone') {
      response.writeHead(404, { 'content-type': 'application/json', 'x-request-id': 'req_9' });
      response.end(JSON.stringify({ message: 'no such card' }));
      return;
    }
    const payload = request.url === '/undocumented' ? { ok: true } : { id: 'c1' };
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(payload));
  });
}

/**
 * M5 task 424: the driver script against the reduced `client-core` SDK, on the sync and the async
 * client, through a stand-in for the scripted server.
 *
 * @remarks
 * - The prepare commands install `./sdk` into a uv venv on 3.14 from the wheelhouse, which holds
 *   `hatchling` and the cp314 wheels (task 404); gate 425's conformance e2e runs that install. This
 *   spec stands in for it, so no wheel is built here: a venv on the wheelhouse's Python with the
 *   pinned wheels, and a `.pth` file that puts `sdk/src` on its path, as an editable install would.
 *   The driver imports the SDK by name either way.
 * - The driver runs with only `ACME_API_KEY` and what Python needs to start in its environment, as
 *   the driver runner isolates it.
 * - The cases that import the SDK say `under Pydantic v2`, so the prerelease gate in
 *   `test/python-process.ts` skips them, with its reason, on a prerelease seeded interpreter; the
 *   stand-in cases import only the driver and always run.
 * - The abort tests wait a scenario's 100 ms. The SDK's first request computes its platform
 *   headers, and `platform.system()` alone takes about 190 ms on Windows (WMI), so the driver warms
 *   that cache before the first call (task 425); otherwise the abort lands before any request
 *   leaves.
 */
describe('the Python conformance driver, on both clients (M5 task 424)', () => {
  const seen: ISeenRequest[] = [];
  let root: string;
  let python: string;
  let server: Server;
  let serverOrigin: string;
  let runIndex = 0;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-conformance-'));
    const { pythonWriter, pythonConformanceDriver } = createTestPythonModule();
    const model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    writeFiles(
      join(root, 'sdk'),
      await pythonWriter.write(model, {
        generatorVersion: '0.0.0-spec',
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
    writeFiles(root, pythonConformanceDriver.files(model));
    python = await installPython(root, 2);
    const sitePackages = execFileSync(
      python,
      ['-I', '-c', 'import sysconfig; print(sysconfig.get_paths()["purelib"])'],
      { encoding: 'utf8' },
    ).trim();
    writeFileSync(join(sitePackages, 'stainlex-spec-sdk.pth'), `${join(root, 'sdk', 'src')}\n`);
    server = createServer((request, response) => {
      answer(request, response, seen);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    serverOrigin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, installTimeoutMs);

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  });

  /** Runs one scenario's calls through the driver and reads its report. */
  async function runDriver(
    variant: string,
    calls: IDriverCallInput[],
    clientOptions: Record<string, JsonValue> = {},
  ): Promise<IReadReport> {
    runIndex += 1;
    const runDirectory = join(root, 'runs', String(runIndex));
    mkdirSync(runDirectory, { recursive: true });
    const inputPath = join(runDirectory, 'input.json');
    const reportPath = join(runDirectory, 'report.json');
    const input = { serverOrigin, fixtureHostSuffix: '.conformance.invalid', clientOptions, calls };
    writeFileSync(inputPath, JSON.stringify(input));
    await runFile(
      python,
      [join(root, 'conformance', 'driver.py'), variant, inputPath, reportPath],
      {
        cwd: root,
        env: new EnvService().resolveIsolatedEnvironment({ ACME_API_KEY: 'k_env' }),
      },
    );
    return JSON.parse(readFileSync(reportPath, 'utf8')) as IReadReport;
  }

  it.each(['sync', 'async'])(
    '%s: client/f10-acceptance-1-a, a retrieve by keyword with the key read from ACME_API_KEY, under Pydantic v2',
    async (variant) => {
      const before = seen.length;
      const report = await runDriver(variant, [
        { target: 'cards.retrieve', args: { card_id: 'c1' }, mode: 'await' },
      ]);

      expect(report).toEqual({
        outcomes: [{ result: { id: 'c1' } }],
        requestedOrigins: ['https://production.conformance.invalid'],
        refusedOrigins: [],
        faults: [],
        logs: [],
      });
      expect(seen.slice(before)).toMatchObject([
        { method: 'GET', url: '/cards/c1', authorization: 'Bearer k_env' },
      ]);
    },
  );

  it.each(['sync', 'async'])(
    '%s: withResponse, concurrent and a verb helper, then a missing target and an unknown argument, under Pydantic v2',
    async (variant) => {
      const report = await runDriver(variant, [
        { target: 'cards.retrieve', args: { card_id: 'c1' }, mode: 'withResponse' },
        { target: 'cards.retrieve', args: { card_id: 'c1' }, mode: 'concurrent', concurrency: 2 },
        { target: 'post', args: { path: '/undocumented', body: { a: 1 } }, mode: 'await' },
        { target: 'cards.missing', mode: 'await' },
        { target: 'cards.retrieve', args: { id: 'c1' }, mode: 'await' },
      ]);

      expect(report.outcomes).toMatchObject([
        {
          result: { id: 'c1' },
          response: { status: 200, headers: { 'content-type': 'application/json' } },
        },
        { runs: [{ result: { id: 'c1' } }, { result: { id: 'c1' } }] },
        { result: { ok: true } },
        { missing: true },
        {},
      ]);
      expect(report.faults).toEqual(["call 4: target 'cards.retrieve' takes no argument id"]);
    },
  );

  it.each(['sync', 'async'])(
    '%s: lumaai-python-6360134a APIStatusError#request_id: a status error has no request_id, the x-request-id header unread, as O, lithic, I, L and H (M7 parity round 3), under Pydantic v2',
    async (variant) => {
      const report = await runDriver(variant, [
        { target: 'cards.retrieve', args: { card_id: 'gone' }, mode: 'await' },
      ]);

      expect(report.faults).toEqual([]);
      expect(report.outcomes).toMatchObject([
        { error: { kind: 'status', status: 404, requestID: null } },
      ]);
    },
  );

  it.each(['sync', 'async'])(
    '%s: an unknown client option is a fault, and no call runs, under Pydantic v2',
    async (variant) => {
      const report = await runDriver(
        variant,
        [{ target: 'cards.retrieve', args: { card_id: 'c1' }, mode: 'await' }],
        { region: 'eu' },
      );

      expect(report.outcomes).toEqual([{}]);
      expect(report.faults).toEqual(['unknown option region']);
    },
  );

  it.each(['sync', 'async'])(
    '%s: a max_retries request option reaches the call through with_options, so a hung call times out once, under Pydantic v2',
    async (variant) => {
      const before = seen.length;
      const report = await runDriver(variant, [
        {
          target: 'cards.retrieve',
          args: { card_id: 'hang' },
          requestOptions: { timeout: 200, max_retries: 0 },
          mode: 'await',
        },
      ]);

      expect(report.faults).toEqual([]);
      expect(report.outcomes).toMatchObject([{ error: { kind: 'timeout' } }]);
      expect(seen.slice(before).map(({ url }) => url)).toEqual(['/cards/hang']);
    },
  );

  it('passes a file argument as its content alone where the method takes FileContent, and as a tuple elsewhere', () => {
    const filePath = join(root, 'content.bin');
    writeFileSync(filePath, 'abc');
    const script = [
      'import io, json, sys',
      `sys.path.insert(0, ${JSON.stringify(join(root, 'conformance'))})`,
      'import driver_support',
      `def file(source): return {"$file": {"name": "raw.bin", "path": ${JSON.stringify(filePath)}, "source": source}}`,
      'content = driver_support.open_argument(file("bytes"), True)',
      'stream = driver_support.open_argument(file("stream"), True)',
      'pair = driver_support.open_argument(file("bytes"), False)',
      'print(json.dumps({"content": content.decode(), "stream": stream.read().decode(), "pair": [pair[0], pair[1].decode()]}))',
    ].join('\n');

    expect(JSON.parse(execFileSync(python, ['-I', '-c', script], { encoding: 'utf8' }))).toEqual({
      content: 'abc',
      stream: 'abc',
      pair: ['raw.bin', 'abc'],
    });
  });

  it('runs pages, iterateAll, consumeStream and downloadToFile on stand-in SDK objects, sync and async', () => {
    const script = [
      'import asyncio, hashlib, json, sys',
      `sys.path.insert(0, ${JSON.stringify(join(root, 'conformance'))})`,
      'import driver_async, driver_support, driver_sync',
      'class Page:',
      '    def __init__(self, n): self.n = n',
      '    def _get_page_items(self): return [{"n": self.n}]',
      '    def has_next_page(self): return self.n < 2',
      '    def get_next_page(self): return Page(self.n + 1)',
      'class AsyncPage(Page):',
      '    async def get_next_page(self): return AsyncPage(self.n + 1)',
      'class Stream:',
      '    closed = False',
      '    def __iter__(self): return iter([{"i": 1}, {"i": 2}, {"i": 3}])',
      '    def close(self): Stream.closed = True',
      'class AsyncStream:',
      '    closed = False',
      '    async def __aiter__(self):',
      '        for i in (1, 2, 3): yield {"i": i}',
      '    async def close(self): AsyncStream.closed = True',
      'class Download:',
      '    def __enter__(self): return self',
      '    def __exit__(self, *exc): return False',
      '    async def __aenter__(self): return self',
      '    async def __aexit__(self, *exc): return False',
      '    def iter_bytes(self): return iter([b"abcd", b"efgh"])',
      'class AsyncDownload(Download):',
      '    async def iter_bytes(self):',
      '        for chunk in (b"abcd", b"efgh"): yield chunk',
      'async def ready(value): return value',
      `run_directory = ${JSON.stringify(root)}`,
      'def prepared(call, sync_value, async_value=None, is_async=False):',
      '    value = async_value if is_async else sync_value',
      '    start = (lambda wrapper: ready(value)) if is_async and not isinstance(value, AsyncDownload) else (lambda wrapper: value)',
      '    return driver_support.PreparedCall(call, start, run_directory)',
      'out = {}',
      'out["pages"] = driver_sync.run_pages(prepared({}, Page(1)))',
      'out["pagesAsync"] = asyncio.run(driver_async.run_pages(prepared({}, None, AsyncPage(1), True)))',
      'out["iterate"] = driver_sync.run_iterate_all(prepared({}, [{"a": 1}, {"a": 2}]))',
      'out["stream"] = driver_sync.run_consume_stream(prepared({"breakAfter": 2}, Stream()))',
      'out["streamAsync"] = asyncio.run(driver_async.run_consume_stream(prepared({"breakAfter": 2}, None, AsyncStream(), True)))',
      'out["closed"] = [Stream.closed, AsyncStream.closed]',
      'out["download"] = driver_sync.run_download_to_file(prepared({"readBytes": 6}, Download()))',
      'out["downloadAsync"] = asyncio.run(driver_async.run_download_to_file(prepared({}, None, AsyncDownload(), True)))',
      'out["sha"] = [hashlib.sha256(b"abcdef").hexdigest(), hashlib.sha256(b"abcdefgh").hexdigest()]',
      'print(json.dumps(out))',
    ].join('\n');
    const out = JSON.parse(
      execFileSync(python, ['-I', '-c', script], { encoding: 'utf8' }),
    ) as IStandInOutcomes;
    const [shortSha, wholeSha] = out.sha;

    expect(out).toMatchObject({
      pages: { result: [[{ n: 1 }], [{ n: 2 }]] },
      pagesAsync: { result: [[{ n: 1 }], [{ n: 2 }]] },
      iterate: { result: [{ a: 1 }, { a: 2 }] },
      stream: { result: [{ i: 1 }, { i: 2 }] },
      streamAsync: { result: [{ i: 1 }, { i: 2 }] },
      closed: [true, true],
      download: { result: { bytesWritten: 6, sha256: shortSha } },
      downloadAsync: { result: { bytesWritten: 8, sha256: wholeSha } },
    });
  });

  it('classifies errors through the entry point, and signs a webhook as Standard Webhooks does', () => {
    const script = [
      'import base64, hashlib, hmac, importlib.util, json',
      `spec = importlib.util.spec_from_file_location("driver", ${JSON.stringify(join(root, 'conformance', 'driver.py'))})`,
      'driver = importlib.util.module_from_spec(spec)',
      'spec.loader.exec_module(driver)',
      'class APIError(Exception): pass',
      'class APIStatusError(APIError):',
      '    status_code = 503',
      'class NotFoundError(APIStatusError):',
      '    status_code = 404',
      'class APIConnectionError(APIError): pass',
      'class APITimeoutError(APIConnectionError): pass',
      'errors = [APIError("event"), APIStatusError("down"), NotFoundError("no"), APIConnectionError("c"), APITimeoutError("t"), ValueError("v")]',
      'classified = [[e["kind"], e["errorClass"], e["status"]] for e in map(driver.classify, errors)]',
      'signed = driver.sign_webhook({"secret": "whsec_" + base64.b64encode(b"key").decode(), "payload": "{}", "timestampOffsetSeconds": 0, "signatures": ["valid"]})',
      'timestamp = signed["headers"]["webhook-timestamp"]',
      'expected = base64.b64encode(hmac.new(b"key", f"msg_conformance.{timestamp}.{{}}".encode(), hashlib.sha256).digest()).decode()',
      'print(json.dumps({"classified": classified, "valid": signed["headers"]["webhook-signature"] == "v1," + expected, "body": signed["body"]}))',
    ].join('\n');

    expect(JSON.parse(execFileSync(python, ['-I', '-c', script], { encoding: 'utf8' }))).toEqual({
      classified: [
        ['client', 'api', null],
        ['status', 'api', 503],
        ['status', 'not_found', 404],
        ['connection', null, null],
        ['timeout', null, null],
        ['client', null, null],
      ],
      valid: true,
      body: '{}',
    });
  });

  // Both abort specs wait 1000 ms, as f16-acceptance-4 does since task 426: on a loaded machine the
  // first request took up to 106 ms to reach the server, so a 100 ms abort could fire before the
  // request existed and record no request. The route never answers, so the wider window only waits.
  it('async: abortAfterMs cancels the task, and the outcome is the abort error, not retried, under Pydantic v2', async () => {
    const before = seen.length;
    const report = await runDriver('async', [
      {
        target: 'cards.retrieve',
        args: { card_id: 'hang' },
        mode: 'abortAfterMs',
        abortAfterMs: 1000,
      },
    ]);

    expect(report.faults).toEqual([]);
    expect(report.outcomes).toMatchObject([{ error: { kind: 'abort', errorClass: null } }]);
    expect(seen.slice(before).map(({ url }) => url)).toEqual(['/cards/hang']);
  });

  it('sync: abortAfterMs closes the client; the SDK raises a connection error, and nothing reaches the server again, under Pydantic v2', async () => {
    const before = seen.length;
    const report = await runDriver('sync', [
      {
        target: 'cards.retrieve',
        args: { card_id: 'hang' },
        mode: 'abortAfterMs',
        abortAfterMs: 1000,
      },
    ]);

    expect(report.faults).toEqual([]);
    expect(report.outcomes).toMatchObject([{ error: { kind: 'connection' } }]);
    expect(seen.slice(before).map(({ url }) => url)).toEqual(['/cards/hang']);
  });
});
