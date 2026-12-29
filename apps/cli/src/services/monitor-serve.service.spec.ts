import {
  AlertChannelKind,
  AlertEventKind,
  DeliveryStatus,
  type IDeliveryResult,
  type IMonitorRunOnceRequest,
  type IMonitorRunReport,
  serverlessHostTimeLimitMs,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MonitorServeService } from './monitor-serve.service.js';

const request: Omit<IMonitorRunOnceRequest, 'hostTimeLimitMs'> = {
  checkDirectory: 'monitors',
  statePath: 'gs://bucket/state.json',
  location: 'default',
  history: null,
  dashboard: null,
  includesDashboardExcerpts: true,
  concurrency: 4,
  reportDirectory: null,
  environment: {},
  runnerLabel: 'Google Cloud Run',
  environmentName: null,
  label: null,
  buildSource: {
    startDirectory: '.',
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
  },
};

/** A report with no checks, which the totals fold to zeros. */
const emptyReport: IMonitorRunReport = {
  schemaVersion: 1,
  label: 'Stainlex monitor',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:00.000Z',
  isFailing: false,
  checks: [],
  notifications: [],
  diagnostics: [],
};

const controllers: AbortController[] = [];
const servers: Array<Promise<void>> = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) {
    controller.abort();
  }
  await Promise.all(servers.splice(0));
});

/** Starts the service on a free port and answers it. */
async function startServing(
  runOnce: (signal: AbortSignal) => Promise<IMonitorRunReport>,
  failures: string[] = [],
  completed: IMonitorRunReport[] = [],
): Promise<string> {
  const controller = new AbortController();
  controllers.push(controller);
  const service = new MonitorServeService(
    { runOnce: (_request, signal): Promise<IMonitorRunReport> => runOnce(signal) },
    request,
    (line) => failures.push(line),
    (report) => completed.push(report),
  );
  const listening = new Promise<number>((resolve) => {
    servers.push(service.serve(0, controller.signal, resolve));
  });
  return `http://127.0.0.1:${await listening}`;
}

describe('MonitorServeService (F48, M16 task 1041)', () => {
  it('gives each run a deadline under the 300 s limit of Cloud Run (F50 task 1704)', async () => {
    const limits: number[] = [];
    const controller = new AbortController();
    controllers.push(controller);
    const service = new MonitorServeService(
      {
        runOnce: ({ hostTimeLimitMs }): Promise<IMonitorRunReport> => {
          limits.push(hostTimeLimitMs);
          return Promise.resolve(emptyReport);
        },
      },
      request,
      () => undefined,
      () => undefined,
    );
    const port = await new Promise<number>((resolve) => {
      servers.push(service.serve(0, controller.signal, resolve));
    });
    await fetch(`http://127.0.0.1:${port}/run`, { method: 'POST' });
    expect(limits).toEqual([serverlessHostTimeLimitMs]);
  });

  it('answers 429 while a run is in flight', async () => {
    let finish: (report: IMonitorRunReport) => void = () => undefined;
    const runOnce = vi.fn(
      () =>
        new Promise<IMonitorRunReport>((resolve) => {
          finish = resolve;
        }),
    );
    const origin = await startServing(runOnce);
    const first = fetch(`${origin}/run`, { method: 'POST' });
    await vi.waitFor(() => expect(runOnce).toHaveBeenCalledTimes(1));
    const second = await fetch(`${origin}/run`, { method: 'POST' });
    expect(second.status).toBe(429);
    expect(runOnce).toHaveBeenCalledTimes(1);
    finish(emptyReport);
    expect((await first).status).toBe(200);
    const third = fetch(`${origin}/run`, { method: 'POST' });
    await vi.waitFor(() => expect(runOnce).toHaveBeenCalledTimes(2));
    finish(emptyReport);
    expect((await third).status).toBe(200);
  });

  it('answers 200 with deliveriesFailed from serve', async () => {
    const failedEmail: IDeliveryResult = {
      channel: 'oncall',
      kind: AlertChannelKind.email,
      event: AlertEventKind.run,
      checks: [],
      status: DeliveryStatus.failed,
      attempts: 3,
      httpStatus: null,
      reason: 'the SMTP relay refused the message',
      claimedBy: null,
    };
    const report: IMonitorRunReport = {
      ...emptyReport,
      isFailing: true,
      deliveries: [failedEmail],
    };
    const completed: IMonitorRunReport[] = [];
    const origin = await startServing(() => Promise.resolve(report), [], completed);
    const response = await fetch(`${origin}/run`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ deliveriesFailed: 1 });
    expect(completed).toEqual([report]);
  });

  it('answers 404 to any other path', async () => {
    const runOnce = vi.fn(() => Promise.resolve(emptyReport));
    const origin = await startServing(runOnce);
    const statuses = await Promise.all([
      fetch(`${origin}/run`).then(({ status }) => status),
      fetch(`${origin}/`, { method: 'POST' }).then(({ status }) => status),
      fetch(`${origin}/run/extra`, { method: 'POST' }).then(({ status }) => status),
      fetch(`${origin}/healthz`).then(({ status }) => status),
    ]);
    expect(statuses).toEqual([404, 404, 404, 404]);
    expect(runOnce).not.toHaveBeenCalled();
  });

  it('answers 500 and reports one redacted line when the run fails', async () => {
    const runOnce = vi
      .fn<(signal: AbortSignal) => Promise<IMonitorRunReport>>()
      .mockRejectedValueOnce(new TypeError('token=secret-value'))
      .mockResolvedValue(emptyReport);
    const failures: string[] = [];
    const origin = await startServing(runOnce, failures);
    const failed = await fetch(`${origin}/run`, { method: 'POST' });
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain('secret-value');
    expect(failures).toEqual(['The run failed: TypeError.']);
    expect((await fetch(`${origin}/run`, { method: 'POST' })).status).toBe(200);
    expect(failures).toHaveLength(1);
  });

  it('reports no line for a run abandoned on shutdown', async () => {
    const failures: string[] = [];
    const runOnce = vi.fn(
      (signal: AbortSignal) =>
        new Promise<IMonitorRunReport>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const origin = await startServing(runOnce, failures);
    const pending = fetch(`${origin}/run`, { method: 'POST' }).catch(() => null);
    await vi.waitFor(() => expect(runOnce).toHaveBeenCalledTimes(1));
    controllers[0]?.abort();
    await pending;
    await Promise.all(servers.splice(0));
    expect(failures).toEqual([]);
  });

  it('keeps answering after an answer handler throws', async () => {
    const broken: IMonitorRunReport = {
      ...emptyReport,
      get checks(): IMonitorRunReport['checks'] {
        throw new Error('broken report');
      },
    };
    const runOnce = vi
      .fn<(signal: AbortSignal) => Promise<IMonitorRunReport>>()
      .mockResolvedValueOnce(broken)
      .mockResolvedValue(emptyReport);
    const origin = await startServing(runOnce);
    await fetch(`${origin}/run`, { method: 'POST' }).catch(() => null);
    expect((await fetch(`${origin}/run`, { method: 'POST' })).status).toBe(200);
  });

  it('drains a body sent with POST /run', async () => {
    const origin = await startServing(() => Promise.resolve(emptyReport));
    const response = await fetch(`${origin}/run`, { method: 'POST', body: 'x'.repeat(1_000_000) });
    expect(response.status).toBe(200);
  });
});
