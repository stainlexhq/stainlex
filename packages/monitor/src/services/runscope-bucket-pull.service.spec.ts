import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedResponse,
  type IScriptedRoute,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it } from 'vitest';

import type { IRunscopeImportRequest } from '../interfaces/i-runscope-import-request.js';
import { RunscopeRequestFailedException } from '../exceptions/runscope-request-failed.exception.js';
import { RunscopeTokenMissingException } from '../exceptions/runscope-token-missing.exception.js';
import { FakeClock } from '../test-support/fake-time.spec-support.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { RunscopeBucketPullService } from './runscope-bucket-pull.service.js';
import { RunscopeExportReaderService } from './runscope-export-reader.service.js';

const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
const stops: Array<() => Promise<void>> = [];
const token = new SecretSentinelScanner(1).values[0] ?? '';
const tokenVariable = 'RUNSCOPE_ACCESS_TOKEN';

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** @returns a JSON answer in the Runscope envelope, the payload under `data`. */
const ok = (data: IScriptedResponse['body']): IScriptedResponse => ({
  action: ScriptedAction.respond,
  status: 200,
  body: { data: data ?? null, error: null, meta: { status: 'success' } },
});

/** The routes of a fake bucket with two tests and one environment. */
const bucketRoutes: IScriptedRoute[] = [
  {
    method: 'GET',
    path: '/buckets/abc/tests',
    responses: [
      ok([
        { id: 't1', name: 'First' },
        { id: 't2', name: 'Second' },
      ]),
    ],
  },
  {
    method: 'GET',
    path: '/buckets/abc/tests/t1',
    responses: [
      ok({
        name: 'First',
        surprise: 1,
        steps: [{ step_type: 'request', method: 'GET', url: 'https://x.test/a' }],
      }),
    ],
  },
  {
    method: 'GET',
    path: '/buckets/abc/tests/t1/schedules',
    responses: [ok([{ environment_id: 'env-1', interval: '1h' }])],
  },
  {
    method: 'GET',
    path: '/buckets/abc/tests/t2',
    responses: [ok({ name: 'Second', steps: [] })],
  },
  {
    method: 'GET',
    path: '/buckets/abc/tests/t2/schedules',
    responses: [ok([])],
  },
  {
    method: 'GET',
    path: '/buckets/abc/environments',
    responses: [ok([{ name: 'prod', initial_variables: { baseUrl: 'https://x.test' } }])],
  },
];

/**
 * @param routes - the fake Runscope's routes.
 * @returns the running fake.
 */
async function startFake(routes: IScriptedRoute[]): Promise<IScriptedServerHandle> {
  const handle = await scriptedServer.start(routes);
  stops.push(() => handle.stop());
  return handle;
}

/**
 * @param apiBaseUrl - `--api-url`.
 * @param environment - the process environment core passes in.
 * @returns a bucket import request.
 */
function requestFor(
  apiBaseUrl: string,
  environment: Record<string, string> = { [tokenVariable]: token },
): IRunscopeImportRequest {
  return {
    filePaths: [],
    bucketKey: 'abc',
    tokenVariable,
    apiBaseUrl,
    outputDirectory: 'out',
    isDryRun: false,
    environment,
  };
}

/**
 * @param stubPorts - `.monitor.invalid` names to the fake's port.
 * @returns the service over a spec requester.
 */
function buildService(stubPorts?: ReadonlyMap<string, number>): RunscopeBucketPullService {
  return new RunscopeBucketPullService(
    new LoopbackOnlyHttpRequester(new NodeHttpRequester(new FakeClock()), stubPorts),
    new RunscopeExportReaderService(),
  );
}

describe('RunscopeBucketPullService (F48, task 951)', () => {
  it("pulls a bucket's tests, steps and environments", async () => {
    const handle = await startFake(bucketRoutes);
    const source = await buildService().pull(requestFor(handle.origin));
    expect(source.tests.map((test) => test.name)).toEqual(['First', 'Second']);
    expect(source.tests[0]?.steps[0]?.url).toBe('https://x.test/a');
    expect(source.environments[0]?.initial_variables).toEqual({ baseUrl: 'https://x.test' });
    expect(source.unknownFields).toEqual([
      { source: '/buckets/abc/tests/t1', pointer: '/surprise' },
    ]);
  });

  it("pulls each test's schedules, tied to that test", async () => {
    const handle = await startFake(bucketRoutes);
    const source = await buildService().pull(requestFor(handle.origin));
    expect(source.schedules).toEqual([
      { schedule: { environment_id: 'env-1', interval: '1h' }, test: source.tests[0] },
    ]);
  });

  it('sends only GET requests', async () => {
    const handle = await startFake(bucketRoutes);
    await buildService().pull(requestFor(handle.origin));
    const recorded = handle.listRecordedRequests();
    expect(recorded).toHaveLength(6);
    expect(recorded.every((entry) => entry.method === 'GET' && !entry.isUnmatched)).toBe(true);
    expect(recorded[0]?.headers.authorization).toBe(`Bearer ${token}`);
    expect(recorded[0]?.headers['user-agent']).toBe('stainlex');
  });

  it('raises RunscopeTokenMissing naming the variable', async () => {
    const handle = await startFake(bucketRoutes);
    const failure = await buildService()
      .pull(requestFor(handle.origin, {}))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RunscopeTokenMissingException);
    expect(failure).toMatchObject({
      code: 'Monitor/RunscopeTokenMissing',
      message: 'No Runscope token was found: set the RUNSCOPE_ACCESS_TOKEN environment variable.',
    });
    expect(handle.listRecordedRequests()).toHaveLength(0);
  });

  it('never puts the token in an error message', async () => {
    const handle = await startFake([
      {
        method: 'GET',
        path: '/buckets/abc/tests',
        responses: [{ action: ScriptedAction.respond, status: 401, rawBody: token }],
      },
    ]);
    const rejected = await buildService()
      .pull(requestFor(handle.origin))
      .catch((error: unknown) => error);
    expect(rejected).toBeInstanceOf(RunscopeRequestFailedException);
    expect(rejected instanceof Error ? rejected.message : '').toContain('status 401');
    const refused = await buildService()
      .pull(requestFor('http://example.com'))
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RunscopeRequestFailedException);
    const texts = [rejected, refused].map((error) =>
      error instanceof Error
        ? `${error.message}
${error.stack ?? ''}`
        : '',
    );
    expect(new SecretSentinelScanner(1).scanTexts(texts)).toEqual([]);
  });

  it('raises RunscopeRequestFailed for an enveloped body that is not the expected shape', async () => {
    const handle = await startFake([
      { method: 'GET', path: '/buckets/abc/tests', responses: [ok({ tests: [] })] },
    ]);
    await expect(buildService().pull(requestFor(handle.origin))).rejects.toThrow(
      /the body is not the expected shape \(\/data /,
    );
  });

  it('raises RunscopeRequestFailed for a bare body with no data envelope (final review B-I4)', async () => {
    const handle = await startFake([
      {
        method: 'GET',
        path: '/buckets/abc/tests',
        responses: [{ action: ScriptedAction.respond, status: 200, body: [] }],
      },
    ]);
    await expect(buildService().pull(requestFor(handle.origin))).rejects.toThrow(
      /the body has no data envelope/,
    );
  });

  it('takes the base URL from --api-url', async () => {
    const handle = await startFake(bucketRoutes);
    const port = Number(new URL(handle.origin).port);
    const service = buildService(new Map([['runscope.monitor.invalid', port]]));
    const source = await service.pull(requestFor('http://runscope.monitor.invalid/'));
    expect(source.tests).toHaveLength(2);
    expect(handle.listRecordedRequests()[0]?.path).toBe('/buckets/abc/tests');
  });
});
