import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  AjvCompilingValidatorSource,
  MonitorBundleTarget,
  PrecompiledValidatorBuilderService,
  renderMonitorDataModule,
  type IAjvRuntimeHelpers,
  type IHttpRequester,
  type IMonitorDataModule,
  type IMonitorHttpExchange,
} from '@stainlex/monitor';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ajvRuntimeHelpers } from '../constants/ajv-runtime-helpers.constant.js';
import { d1HistoryStatements } from '../constants/d1-statements.constant.js';
import type { IMonitorWorkerEnv } from '../interfaces/i-monitor-worker-env.js';
import type { IWorkersScheduledModule } from '../interfaces/i-workers-scheduled-module.js';
import { createWorkersModule } from './cloudflare-workers.handler-factory.js';
import { d1Schema, readOldD1Schema } from './history-stores.spec-support.js';
import { InMemoryD1Database } from './in-memory-d1.spec-support.js';
import { InMemoryD1HistoryDatabase } from './in-memory-d1-history.spec-support.js';
import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { buildSpecCheckFile } from './spec-check-file.spec-support.js';
import { SqliteD1Database } from './sqlite-d1.spec-support.js';
import type { ISpecWorkerRig } from './spec-worker-rig.spec-support.js';

/** The addresses a spec's runs called, in order, and which runs' reports hold the upgrade Note. */
interface ISpecRunCalls {
  calls: string[];
  isNoted: boolean[];
}

const slackHook = 'https://hooks.slack.test/services/T000/B000/secret-token';
const controller = { cron: '* * * * *', type: 'scheduled', scheduledTime: 0 };
const reportKeyPattern = /^reports\/\d{4}-\d{2}-\d{2}T[\d-]+\.\d{3}Z\.html$/;
let scratchDirectory = '';
let precompiledData: IMonitorDataModule;

/** Narrows an imported data module to `IMonitorDataModule`. */
function isDataModule(value: unknown): value is IMonitorDataModule {
  return typeof value === 'object' && value !== null && 'createPrecompiledValidators' in value;
}

/** A data module over check files whose validators are the real pre-compiled ones `monitor bundle` writes. */
function bundleData(
  checks: readonly string[],
  extraFiles = precompiledData.files,
): IMonitorDataModule {
  return {
    ...precompiledData,
    files: [
      ...checks.map((text, index) => ({ path: `monitors/check-${index}.monitor.yml`, text })),
      ...extraFiles,
    ],
  };
}

/** The Worker's bindings over memory, with the given variables beside them. */
function createRig(variables: Record<string, string> = {}): ISpecWorkerRig {
  const database = new InMemoryD1Database();
  const bucket = new InMemoryR2Bucket();
  const env: IMonitorWorkerEnv = {
    STAINLEX_MONITOR_DB: database,
    STAINLEX_MONITOR_REPORT_BUCKET: bucket,
    ...variables,
  };
  return { env, database, bucket, sent: [] };
}

/** An HTTP requester that records each request into the rig and answers it. */
function createRequester(rig: ISpecWorkerRig, status = 200, body = ''): IHttpRequester {
  return {
    send: (request): Promise<IMonitorHttpExchange> => {
      rig.sent.push(request);
      return Promise.resolve({
        status: request.url === slackHook ? 200 : status,
        headers: {},
        body: new TextEncoder().encode(request.url === slackHook ? '' : body),
        timeMs: 1,
        failure: null,
      });
    },
  };
}

/** Answers one cron trigger and waits for the work it handed to `waitUntil`. */
async function invoke(module: IWorkersScheduledModule, env: IMonitorWorkerEnv): Promise<number> {
  const waited: Array<Promise<void>> = [];
  module.scheduled(controller, env, {
    waitUntil: (promise) => {
      waited.push(promise.then(() => undefined));
    },
  });
  await Promise.all(waited);
  return waited.length;
}

beforeAll(async () => {
  scratchDirectory = await mkdtemp(join(tmpdir(), 'workers-handler-'));
  const modulePath = join(scratchDirectory, 'monitor-data.mjs');
  await writeFile(
    modulePath,
    renderMonitorDataModule({
      target: MonitorBundleTarget.cloudflareWorkers,
      cliVersion: '1.2.3',
      files: [],
      apiModel: null,
      validatorFactorySource: new PrecompiledValidatorBuilderService().build([], true)
        .factorySource,
      hasScripts: false,
    }),
  );
  const imported: unknown = await import(pathToFileURL(modulePath).href);
  if (!isDataModule(imported)) {
    throw new Error('the rendered data module has no validator factory');
  }
  precompiledData = imported;
});

afterAll(async () => {
  await rm(scratchDirectory, { recursive: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createWorkersModule (F48, M16 task 1031)', () => {
  it("runs the bundle's due checks once under the D1 lease, kept alive through waitUntil", async () => {
    const errorLog = vi.spyOn(console, 'error');
    const rig = createRig();
    const module = createWorkersModule(
      bundleData([buildSpecCheckFile({ name: 'a' })]),
      createRequester(rig),
    );

    expect(await invoke(module, rig.env)).toBe(1);
    await invoke(module, rig.env);

    expect(rig.sent.map(({ url }) => url)).toEqual(['https://example.test/ok']);
    expect(rig.database.document).toContain('"a"');
    expect(rig.database.leaseHolder).toMatch(/^Cloudflare Workers-/);
    expect(rig.database.leaseExpiresAt).toBe(0);
    expect([...rig.bucket.objects.keys()].every((key) => reportKeyPattern.test(key))).toBe(true);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('m17-condition-acceptance-1: runs a block in the Workers bundle', async () => {
    const errorLog = vi.spyOn(console, 'error');
    const rig = createRig();
    const check = [
      'name: blocks',
      'schedule: { every: 1h }',
      'steps:',
      '  - if: { left: "a", is: equals, right: a }',
      '    steps: [{ request: { method: GET, url: "https://example.test/yes" } }]',
      '  - if: { left: "a", is: equals, right: b }',
      '    steps: [{ request: { method: GET, url: "https://example.test/no" } }]',
      '',
    ].join('\n');

    await invoke(createWorkersModule(bundleData([check]), createRequester(rig)), rig.env);

    expect(rig.sent.map(({ url }) => url)).toEqual(['https://example.test/yes']);
    expect(rig.database.document).toContain('"blocks"');
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('runs the signed webhook channel in the Workers bundle', async () => {
    const errorLog = vi.spyOn(console, 'error');
    const hook = 'https://hooks.example.test/in';
    const rig = createRig({
      WEBHOOK_URL: hook,
      WEBHOOK_SECRET: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
    });
    const check = buildSpecCheckFile({ name: 'a', status: 201 }).replace(
      'steps:',
      'alerts: [ops]\nsteps:',
    );
    const channels = [
      'channels:',
      '  ops: { webhook: { url: "{{env.WEBHOOK_URL}}", secret: "{{env.WEBHOOK_SECRET}}" } }',
      '',
    ].join('\n');
    const bundled = bundleData([check], [{ path: 'monitors/config.yml', text: channels }]);
    // Task 1224 pre-compiles the `config.yml` validator into a bundle; until then the spec supplies it.
    const data: IMonitorDataModule = {
      ...bundled,
      createPrecompiledValidators: (helpers) => ({
        ...bundled.createPrecompiledValidators(helpers),
        settingsFile: new AjvCompilingValidatorSource().settingsFile(),
      }),
    };

    await invoke(createWorkersModule(data, createRequester(rig)), rig.env);

    const post = rig.sent.find(({ url }) => url === hook);
    expect(post?.headers['webhook-signature']).toMatch(/^v1,[A-Za-z0-9+/]+=*$/);
    expect(post?.headers['webhook-id']).toMatch(/^[0-9a-f]{64}$/);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('runs every check in the environment the deploy names', async () => {
    const rig = createRig({ STAINLEX_MONITOR_ENVIRONMENT: 'staging' });
    const environments = 'environments:\n  staging:\n    baseUrl: https://staging.example.test\n';
    const data = bundleData(
      [buildSpecCheckFile({ name: 'a', path: '/ok' })],
      [{ path: 'monitors/environments.yml', text: environments }],
    );

    await invoke(createWorkersModule(data, createRequester(rig)), rig.env);

    expect(rig.sent.map(({ url }) => url)).toEqual(['https://staging.example.test/ok']);
  });

  it('keeps the newest 20 reports after 25 runs', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const rig = createRig();
    const module = createWorkersModule(
      bundleData([buildSpecCheckFile({ name: 'a' })]),
      createRequester(rig),
    );
    const firstRunMs = Date.parse('2026-12-12T00:00:00.000Z');

    for (let run = 0; run < 25; run += 1) {
      vi.setSystemTime(firstRunMs + run * 60_000);
      await invoke(module, rig.env);
    }

    const kept = [...rig.bucket.objects.keys()].sort();
    expect(kept).toHaveLength(20);
    expect(kept[0]).toBe('reports/2026-12-12T00-05-00.000Z.html');
    expect(kept[19]).toBe('reports/2026-12-12T00-24-00.000Z.html');
  });

  it('names the report r2://<bucket>/reports/<time>.html on the card', async () => {
    const rig = createRig({
      SLACK_HOOK: slackHook,
      STAINLEX_MONITOR_REPORT_BUCKET_NAME: 'acme-reports',
    });
    const data = bundleData([buildSpecCheckFile({ name: 'a', isRouted: true })]);

    await invoke(createWorkersModule(data, createRequester(rig, 500)), rig.env);

    const [reportKey] = [...rig.bucket.objects.keys()];
    expect(reportKey).toMatch(reportKeyPattern);
    const card = rig.sent.find(({ url }) => url === slackHook);
    expect(new TextDecoder().decode(card?.body)).toContain(`r2://acme-reports/${reportKey}`);
  });

  it('names the binding on the card when the deploy does not name the bucket', async () => {
    const rig = createRig({ SLACK_HOOK: slackHook });
    const data = bundleData([buildSpecCheckFile({ name: 'a', isRouted: true })]);

    await invoke(createWorkersModule(data, createRequester(rig, 500)), rig.env);

    const [reportKey] = [...rig.bucket.objects.keys()];
    const card = rig.sent.find(({ url }) => url === slackHook);
    expect(new TextDecoder().decode(card?.body)).toContain(
      `r2://STAINLEX_MONITOR_REPORT_BUCKET/${reportKey}`,
    );
  });

  it('runs with the precompiled validators only', async () => {
    const compiling = [
      vi.spyOn(AjvCompilingValidatorSource.prototype, 'checkFile'),
      vi.spyOn(AjvCompilingValidatorSource.prototype, 'environmentsFile'),
      vi.spyOn(AjvCompilingValidatorSource.prototype, 'state'),
      vi.spyOn(AjvCompilingValidatorSource.prototype, 'responseSchema'),
    ];
    const rig = createRig();
    const data = bundleData([buildSpecCheckFile({ name: 'a' })]);
    const factory = vi.fn((helpers: IAjvRuntimeHelpers) =>
      data.createPrecompiledValidators(helpers),
    );

    await invoke(
      createWorkersModule({ ...data, createPrecompiledValidators: factory }, createRequester(rig)),
      rig.env,
    );
    await invoke(
      createWorkersModule({ ...data, createPrecompiledValidators: factory }, createRequester(rig)),
      rig.env,
    );

    expect(factory.mock.calls).toEqual([[ajvRuntimeHelpers], [ajvRuntimeHelpers]]);
    expect(compiling.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    expect(rig.sent.map(({ url }) => url)).toEqual(['https://example.test/ok']);
    expect(rig.database.document).toContain('"a"');
  });

  it('runs nothing, posts nothing, writes nothing and logs the code while another run holds the lease', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rig = createRig({ SLACK_HOOK: slackHook });
    rig.database.leaseHolder = 'another run';
    rig.database.leaseExpiresAt = Date.now() + 60_000;
    const data = bundleData([buildSpecCheckFile({ name: 'a', isRouted: true, status: 500 })]);

    await invoke(createWorkersModule(data, createRequester(rig)), rig.env);

    expect(rig.sent).toEqual([]);
    expect(rig.bucket.objects.size).toBe(0);
    expect(rig.database.document).toBeNull();
    expect(rig.database.leaseHolder).toBe('another run');
    expect(errorLog.mock.calls).toEqual([['Monitor/RunLeaseHeld']]);
  });

  it('refuses a script at run time', async () => {
    const rig = createRig();
    const data = bundleData([buildSpecCheckFile({ name: 'a', script: 'log(1)' })]);

    await invoke(createWorkersModule(data, createRequester(rig)), rig.env);

    expect(rig.sent).toEqual([]);
    expect(rig.database.document).toContain('"failed"');
  });

  it('keeps the stored state when D1 cannot be read', async () => {
    const rig = createRig();
    rig.database.document = 'kept';
    rig.database.isFailingReads = true;

    await invoke(
      createWorkersModule(bundleData([buildSpecCheckFile({ name: 'a' })]), createRequester(rig)),
      rig.env,
    );

    expect(rig.database.document).toBe('kept');
  });

  it('fails the run, naming the binding, when wrangler.toml leaves the D1 or R2 binding out', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rig = createRig();
    const module = createWorkersModule(bundleData([]), createRequester(rig));

    await expect(invoke(module, { STAINLEX_MONITOR_REPORT_BUCKET: rig.bucket })).rejects.toThrow(
      'STAINLEX_MONITOR_DB is not bound',
    );
    await expect(invoke(module, { STAINLEX_MONITOR_DB: rig.database })).rejects.toThrow(
      'STAINLEX_MONITOR_REPORT_BUCKET is not bound',
    );
    expect(errorLog.mock.calls).toEqual([
      ['Monitor run failed: Error'],
      ['Monitor run failed: Error'],
    ]);
    expect(rig.sent).toEqual([]);
  });

  it('refuses a history set twice, or set to anything but the D1 binding, without echoing it (F48 M17, task 1213)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const twice = createRig({ STAINLEX_MONITOR_HISTORY: 'd1://STAINLEX_MONITOR_DB' });
    const other = createRig({ STAINLEX_MONITOR_HISTORY: 's3://secret-history/x' });
    const check = bundleData([buildSpecCheckFile({ name: 'a' })]);

    await expect(
      invoke(createWorkersModule(check, createRequester(twice)), {
        ...twice.env,
        STAINLEX_MONITOR_HISTORY_BUCKET: new InMemoryR2Bucket(),
      }),
    ).rejects.toThrow(
      'STAINLEX_MONITOR_HISTORY_BUCKET and STAINLEX_MONITOR_HISTORY are both set: keep the history in one',
    );
    const refused = invoke(createWorkersModule(check, createRequester(other)), other.env);
    await expect(refused).rejects.toThrow(
      'STAINLEX_MONITOR_HISTORY is not d1://STAINLEX_MONITOR_DB: on Workers bind STAINLEX_MONITOR_HISTORY_BUCKET for R2 instead',
    );
    await expect(refused).rejects.not.toThrow(/secret-history/);
    expect([...twice.sent, ...other.sent]).toEqual([]);
  });

  it('m17-history-acceptance-1 end to end: a run with the history bucket bound writes its record and summary to it', async () => {
    const rig = createRig();
    const historyBucket = new InMemoryR2Bucket();
    const module = createWorkersModule(
      bundleData([buildSpecCheckFile({ name: 'a' })]),
      createRequester(rig),
    );

    await invoke(module, { ...rig.env, STAINLEX_MONITOR_HISTORY_BUCKET: historyBucket });

    const keys = [...historyBucket.objects.keys()].sort();
    expect(keys).toHaveLength(4);
    expect(keys[0]).toMatch(/^history\/days\/default\/\d{4}-\d{2}-\d{2}\.json$/u);
    expect(keys[1]).toBe('history/feed/default.json');
    expect(keys[2]).toMatch(/^history\/runs\/default\/\d{4}-\d{2}-\d{2}\/.+\.json$/u);
    expect(keys[3]).toBe('history/summary/default.json');
  });

  it('says once that history in D1 has no status feed', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T10:00:00.000Z') });
    const rig = createRig({ STAINLEX_MONITOR_HISTORY: 'd1://STAINLEX_MONITOR_DB' });
    const history = new InMemoryD1HistoryDatabase();
    const env: IMonitorWorkerEnv = {
      ...rig.env,
      STAINLEX_MONITOR_DB: {
        prepare: (sql) =>
          (Object.values<string>(d1HistoryStatements).includes(sql)
            ? history
            : rig.database
          ).prepare(sql),
        batch: (statements) => history.batch(statements),
      },
    };
    const module = createWorkersModule(
      bundleData([buildSpecCheckFile({ name: 'a' })]),
      createRequester(rig),
    );
    for (const time of ['29T10:00', '29T10:10', '29T23:50', '30T00:10']) {
      vi.setSystemTime(new Date(`2026-12-${time}:00.000Z`));
      await invoke(module, env);
    }

    // Once on the first run of each UTC day, and on no other run of it.
    const pages = [...rig.bucket.objects].sort(([left], [right]) => (left < right ? -1 : 1));
    const isSaid = pages.map(([, page]) => page.includes('history in D1 has no status feed'));
    expect(isSaid).toEqual([true, false, false, true]);
    expect(history.runs).toHaveLength(4);
  });

  it('sends the same heartbeats after the upgrade as before, whatever the D1 history lacks (F50 tasks 1707 and 1709)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T10:00:00.000Z') });
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const heartbeat = {
      path: 'monitors/config.yml',
      text: 'heartbeat: { url: "{{env.HEARTBEAT_URL}}", failUrl: "{{env.HEARTBEAT_FAIL_URL}}" }',
    };
    /** Four runs over two UTC days: the calls they made, and which of their reports hold the Note's code. */
    const runFourTimes = async (
      schema: string,
      variables: Record<string, string>,
    ): Promise<ISpecRunCalls> => {
      const rig = createRig({
        HEARTBEAT_URL: 'https://heartbeat.test/ok',
        HEARTBEAT_FAIL_URL: 'https://heartbeat.test/fail',
        ...variables,
      });
      const env = { ...rig.env, STAINLEX_MONITOR_DB: new SqliteD1Database(schema) };
      const module = createWorkersModule(
        bundleData([buildSpecCheckFile({ name: 'a' })], [heartbeat]),
        createRequester(rig),
      );
      for (const time of ['29T10:00', '29T10:10', '30T00:10', '30T00:20']) {
        vi.setSystemTime(new Date(`2026-12-${time}:00.000Z`));
        await invoke(module, env);
      }
      const pages = [...rig.bucket.objects].sort(([left], [right]) => (left < right ? -1 : 1));
      return {
        calls: rig.sent.map(({ url }) => url),
        isNoted: pages.map(
          ([, page]) =>
            page.includes('Monitor/UpgradeStepNeeded') &&
            page.includes('history in D1 has no status feed'),
        ),
      };
    };
    const history = { STAINLEX_MONITOR_HISTORY: 'd1://STAINLEX_MONITOR_DB' };
    // With no history nothing new is said, so these are the calls stainlex 0.4 made.
    const before = await runFourTimes(readOldD1Schema(), {});
    expect(before.calls.filter((url) => url === 'https://heartbeat.test/ok')).toHaveLength(4);
    expect(before.isNoted).toEqual([false, false, false, false]);
    for (const schema of [readOldD1Schema(), d1Schema]) {
      const after = await runFourTimes(schema, history);
      expect(after.calls).toEqual(before.calls);
      expect(after.isNoted).toEqual([true, false, true, false]);
    }
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('writes no history when neither STAINLEX_MONITOR_HISTORY nor its bucket is set', async () => {
    const rig = createRig();
    const module = createWorkersModule(
      bundleData([buildSpecCheckFile({ name: 'a' })]),
      createRequester(rig),
    );

    await invoke(module, rig.env);

    expect([...rig.bucket.objects.keys()].filter((key) => key.startsWith('history/'))).toEqual([]);
  });

  it('leaves excerpts out on Workers when switched off', async () => {
    const dashboardPages = async (switchedOff: string): Promise<string> => {
      const rig = createRig({
        STAINLEX_MONITOR_DASHBOARD: 'r2://STAINLEX_MONITOR_REPORT_BUCKET/site',
        STAINLEX_MONITOR_NO_EXCERPTS: switchedOff,
      });
      const module = createWorkersModule(
        bundleData([buildSpecCheckFile({ name: 'a' })]),
        createRequester(rig, 500, 'excerpt-marker-body'),
      );
      await invoke(module, { ...rig.env, STAINLEX_MONITOR_HISTORY_BUCKET: new InMemoryR2Bucket() });
      return [...rig.bucket.objects]
        .filter(([key]) => key.startsWith('site/'))
        .map(([, text]) => text)
        .join('');
    };

    expect(await dashboardPages('')).toContain('excerpt-marker-body');
    expect(await dashboardPages('true')).not.toContain('excerpt-marker-body');
  });

  it('has at most four checks waiting for an answer at once, below the six a Worker may have', async () => {
    const rig = createRig();
    const requester = createRequester(rig);
    let waiting = 0;
    let mostWaiting = 0;
    const counting: IHttpRequester = {
      send: async (request, options): Promise<IMonitorHttpExchange> => {
        waiting += 1;
        mostWaiting = Math.max(mostWaiting, waiting);
        await new Promise<void>((resolve) => {
          setImmediate(resolve);
        });
        waiting -= 1;
        return requester.send(request, options);
      },
    };
    const names = Array.from({ length: 12 }, (_, index) => `check-${index}`);
    const module = createWorkersModule(
      bundleData(names.map((name) => buildSpecCheckFile({ name }))),
      counting,
    );

    await invoke(module, rig.env);

    expect(mostWaiting).toBe(4);
  });

  it('refuses a reports bucket name that holds a slash, without echoing it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rig = createRig({ STAINLEX_MONITOR_REPORT_BUCKET_NAME: 'secret-bucket/with-slash' });
    const module = createWorkersModule(
      bundleData([buildSpecCheckFile({ name: 'a' })]),
      createRequester(rig),
    );

    const run = invoke(module, rig.env);

    await expect(run).rejects.toThrow(
      'STAINLEX_MONITOR_REPORT_BUCKET_NAME is not a bucket name: it must hold no "/"',
    );
    await expect(run).rejects.not.toThrow(/secret-bucket/);
    expect(rig.sent).toEqual([]);
    expect(rig.database.leaseExpiresAt).toBe(0);
    expect(rig.database.leaseHolder).toBe('');
  });
});
