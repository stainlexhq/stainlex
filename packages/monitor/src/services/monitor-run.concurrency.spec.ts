import { SpecPointerService } from '@stainlex/openapi';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defaultMonitorConcurrency } from '../constants/monitor-defaults.constant.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalRandom } from './global.random.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';
import { MonitorRunService } from './monitor-run.service.js';
import { NotificationService } from './notification.service.js';
import { StepExecutorService } from './step-executor.service.js';

/** The checks, and so the sockets, of the run: a hanging server that holds each for its whole step timeout. */
const checkCount = 100;
const stepTimeoutMs = 30_000;

/** Holds each request for its whole timeout on the fake timer, as a server that never answers does. */
class HangingRequester implements IHttpRequester {
  inFlight = 0;

  sent = 0;

  send(request: IMonitorHttpRequest): Promise<IMonitorHttpExchange> {
    this.inFlight += 1;
    this.sent += 1;
    return new Promise((resolve) => {
      setTimeout(() => {
        this.inFlight -= 1;
        resolve({
          status: 200,
          headers: {},
          body: new Uint8Array(),
          timeMs: request.timeoutMs,
          failure: null,
        });
      }, request.timeoutMs);
    });
  }
}

/** One check that calls the hanging server. */
function hangingCheck(name: string): string {
  return [
    `name: ${name}`,
    'steps:',
    '  - request:',
    '      method: GET',
    '      url: http://127.0.0.1:1/hang',
    '    assert:',
    '      - source: status',
    '        is: equals',
    '        value: 200',
    '',
  ].join('\n');
}

/** Runs the 100 hanging checks at the default concurrency; resolves when the run has ended. */
function runHangingChecks(requester: IHttpRequester, onEnd: () => void): Promise<unknown> {
  const directory = writeMonitorDirectory(
    Object.fromEntries(
      Array.from({ length: checkCount }, (_, index) => [
        `c${index}.monitor.yml`,
        hangingCheck(`c${index}`),
      ]),
    ),
  );
  const clock = new FakeClock();
  const timer = new FakeTimer(clock);
  const service = new MonitorRunService(
    buildCheckFileLoader(),
    new CheckRunService(
      new StepExecutorService(
        requester,
        timer,
        new RefusingScriptSandbox(),
        new SpecPointerService(),
      ),
      timer,
      clock,
      '1.2.3',
    ),
    new NotificationService(() => {
      throw new Error('no channel is used with notifications off');
    }, timer),
    {
      clock,
      httpRequester: requester,
      timer,
      random: new GlobalRandom(),
      stateStore: new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()),
      createRunHistoryStore: (history): FileRunHistoryStore => new FileRunHistoryStore(history),
      reportStore: new FileRunReportStore(),
      loadApiModel: { load: (): Promise<null> => Promise.resolve(null) },
      validatorSource: new AjvCompilingValidatorSource(),
    },
  );
  return service
    .run(
      {
        checkDirectory: directory,
        statePath: `${directory}/state.json`,
        names: [],
        isDueOnly: false,
        environmentName: null,
        label: null,
        concurrency: defaultMonitorConcurrency,
        runnerIntervalMs: null,
        runnerLabel: null,
        isNotifying: false,
        repositoryRoot: directory,
        reportPath: null,
        overlapSkippedByName: new Map(),
        hostTimeLimitMs: null,
        location: 'default',
        history: null,
        dashboard: null,
        includesDashboardExcerpts: true,
        environment: {},
        buildSource: {
          startDirectory: directory,
          configOverride: null,
          specOverrides: [],
          isVerbose: false,
          allowRemoteRefs: false,
        },
      },
      new AbortController().signal,
    )
    .finally(onEnd);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('MonitorRunService concurrency (F50 task 1701)', () => {
  it('runs 100 checks that hang to 30 s in 3.5 minutes on a fake timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const requester = new HangingRequester();
    const run = { isEnded: false };
    const startedAt = Date.now();
    const ended = runHangingChecks(requester, () => {
      run.isEnded = true;
    });
    while (!run.isEnded) {
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      const remaining = checkCount - (requester.sent - requester.inFlight);
      if (
        requester.inFlight > 0 &&
        requester.inFlight === Math.min(defaultMonitorConcurrency, remaining)
      ) {
        await vi.advanceTimersByTimeAsync(stepTimeoutMs);
      }
    }
    await ended;
    expect(requester.sent).toBe(checkCount);
    expect(Date.now() - startedAt).toBe(210_000);
  });
});
