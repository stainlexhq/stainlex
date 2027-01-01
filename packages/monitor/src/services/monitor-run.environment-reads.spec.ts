import { SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createAlertChannel } from '../alert-channel.wiring.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IBundledFile } from '../interfaces/i-bundled-file.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IMonitorRunnerParts } from '../interfaces/i-monitor-runner-parts.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import { runMonitorOnce } from '../run-monitor-once.function.js';
import { FakeClock, HoldingTimer } from '../test-support/fake-time.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { GlobalRandom } from './global.random.js';
import { InMemoryMonitorFileSource } from './in-memory.monitor-file-source.js';
import { NoRunLease } from './no.run-lease.js';

/** What one run sent and reported. */
interface IRecordedRun {
  requests: IMonitorHttpRequest[];
  report: IMonitorRunReport;
}

/** Runs check files once over memory; every request is answered 500 with its own URL and token in the body. */
async function runChecks(
  files: readonly IBundledFile[],
  environment: Readonly<Record<string, string>>,
): Promise<IRecordedRun> {
  const clock = new FakeClock();
  const requests: IMonitorHttpRequest[] = [];
  const parts: IMonitorRunnerParts = {
    clock,
    monotonicClock: clock,
    httpRequester: {
      send: (sent) => {
        requests.push(sent);
        const echo = JSON.stringify({ url: sent.url, token: sent.headers.authorization });
        return Promise.resolve({
          status: 500,
          headers: { 'content-type': 'application/json' },
          body: new TextEncoder().encode(echo),
          timeMs: 1,
          failure: null,
        });
      },
    },
    slackNotifier: { post: () => Promise.reject(new Error('no Slack post here')) },
    alertChannels: (name, config) => createAlertChannel(name, config, parts),
    stateStore: {
      read: () =>
        Promise.resolve({
          state: { schemaVersion: 1, checks: [] },
          problem: null,
          revision: null,
        }),
      write: () => Promise.resolve({ isWritten: true, problem: null, isConflict: false }),
    },
    createRunHistoryStore: (history) => new FileRunHistoryStore(history),
    reportStore: { write: () => Promise.resolve(), prune: () => Promise.resolve() },
    scriptSandbox: new RefusingScriptSandbox(),
    fileSource: new InMemoryMonitorFileSource(files),
    timer: new HoldingTimer(),
    yamlSourceService: createSourcePositionsModule().yamlSourceService,
    specPointerService: new SpecPointerService(),
    generatorVersion: '1.2.3',
    loadApiModel: { load: () => Promise.resolve(null) },
    validatorSource: new AjvCompilingValidatorSource(),
    runLease: new NoRunLease(),
    random: new GlobalRandom(),
  };
  const report = await runMonitorOnce(
    {
      checkDirectory: 'monitors',
      statePath: 'state/monitor-state.json',
      location: 'default',
      history: null,
      dashboard: null,
      includesDashboardExcerpts: true,
      concurrency: 4,
      hostTimeLimitMs: 300_000,
      reportDirectory: null,
      environment,
      environmentName: null,
      runnerLabel: 'test',
      label: null,
      buildSource: {
        startDirectory: '.',
        configOverride: null,
        specOverrides: [],
        isVerbose: false,
        allowRemoteRefs: false,
      },
    },
    parts,
    new AbortController().signal,
  );
  return { requests, report };
}

describe('{{env.NAME}} in a baseUrl and in the variables of a check (F48, 2027-01-01)', () => {
  it('sends to a baseUrl from a variable and shows none of it', async () => {
    const baseUrl = 'https://api.example.test/hidden-tenant-77/';
    const { requests, report } = await runChecks(
      [
        {
          path: 'monitors/environments.yml',
          text: 'environments:\n  local:\n    baseUrl: "{{env.API_BASE_URL}}"\n',
        },
        {
          path: 'monitors/echo.monitor.yml',
          text: [
            'name: echo',
            'environment: local',
            'schedule: { every: 1h }',
            'steps:',
            '  - request: { method: GET, path: /echo }',
            '    assert: [{ source: status, is: equals, value: 200 }]',
            '',
          ].join('\n'),
        },
      ],
      { API_BASE_URL: baseUrl },
    );

    expect(requests.map(({ url }) => url)).toEqual([`${baseUrl}echo`]);
    expect(requests[0]?.allowedHosts).toEqual(['api.example.test']);
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.failed);
    expect(report.checks[0]?.steps[0]?.request?.url).toBe('{{env.API_BASE_URL}}echo');
    expect(JSON.stringify(report)).not.toContain('hidden-tenant-77');
  });

  it("resolves and masks one in a check's own variable", async () => {
    const token = 'tok-check-variable-secret';
    const { requests, report } = await runChecks(
      [
        {
          path: 'monitors/echo.monitor.yml',
          text: [
            'name: echo',
            'schedule: { every: 1h }',
            'variables: { token: "{{env.API_TOKEN}}" }',
            'steps:',
            '  - request:',
            '      method: GET',
            '      url: https://api.example.test/echo',
            '      headers: { authorization: "Bearer {{token}}" }',
            '    assert: [{ source: status, is: equals, value: 200 }]',
            '',
          ].join('\n'),
        },
      ],
      { API_TOKEN: token },
    );

    expect(requests[0]?.headers.authorization).toBe(`Bearer ${token}`);
    expect(JSON.stringify(report)).not.toContain(token);
    expect(JSON.stringify(report)).toContain('{{env.API_TOKEN}}');
  });
});
