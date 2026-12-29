import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IClock } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { stainlexVersion } from '../../../core/src/constants/stainlex-version.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IMonitorRunnerParts } from '../interfaces/i-monitor-runner-parts.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IRunscopeImportOutcome } from '../interfaces/i-runscope-import-outcome.js';
import { createMonitorRunner } from '../monitor-run.wiring.js';
import { createRunscopeImportService } from '../runscope-import.wiring.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { GlobalRandom } from './global.random.js';
import { NodeMonitorFileSource } from './node.monitor-file-source.js';
import { NoRunLease } from './no.run-lease.js';
import { createAlertChannel } from '../alert-channel.wiring.js';

/**
 * An imported Runscope subtest runs as imported (F48, import hardening fix round 1, 2026-12-12): the caller reads the
 * subtest's result variables under its own names (`variables.mailFromResult` as `ownerMail`), and its Basic auth
 * reads them, with no edit to any imported file. Hand-written fixture in the real export's shapes.
 */

const directory = mkdtempSync(join(tmpdir(), 'stainlex-import-runs-'));
const clock: IClock = { now: () => new Date('2026-12-12T00:00:00.000Z') };

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const createUser = {
  trigger_url: 'https://api.runscope.com/radar/00000000-0000-4000-8000-0000000000a1/trigger',
  name: 'Open Session',
  version: '1.0',
  exported_at: 1700000000,
  description: null,
  steps: [
    {
      step_type: 'request',
      method: 'POST',
      url: 'https://api.example.test/sessions',
      headers: {},
      auth: {},
      assertions: [{ source: 'response_status', comparison: 'equal_number', value: 200 }],
      variables: [
        { source: 'response_json', property: 'Mail', name: 'mailFromResult' },
        { source: 'response_json', property: 'Code', name: 'codeFromResult' },
      ],
      scripts: [],
      before_scripts: [],
    },
  ],
};

const getProject = {
  trigger_url: 'https://api.runscope.com/radar/00000000-0000-4000-8000-0000000000a2/trigger',
  name: 'List Orders',
  version: '1.0',
  exported_at: 1700000000,
  description: null,
  steps: [
    {
      step_type: 'subtest',
      test_uuid: '00000000-0000-4000-8000-0000000000a1',
      bucket_key: 'bucket1',
      environment_uuid: '',
      use_parent_environment: true,
      trigger_token: null,
      params: [],
      assertions: [
        { source: 'response_json', property: 'result', comparison: 'equal', value: 'pass' },
      ],
      variables: [
        { source: 'response_json', property: 'variables.mailFromResult', name: 'ownerMail' },
        {
          source: 'response_json',
          property: 'variables.codeFromResult',
          name: 'ownerCode',
        },
      ],
      scripts: [],
      before_scripts: [],
    },
    {
      step_type: 'request',
      method: 'GET',
      url: 'https://api.example.test/orders',
      headers: {},
      auth: { auth_type: 'basic', username: '{{ownerMail}}', password: '{{ownerCode}}' },
      assertions: [{ source: 'response_status', comparison: 'equal_number', value: 200 }],
      variables: [],
      scripts: [],
      before_scripts: [],
    },
  ],
};

/** Answers every request 200 with the user the first test reads. */
const answer = (): Promise<IMonitorHttpExchange> =>
  Promise.resolve({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: new TextEncoder().encode('{"Mail":"owner@example.test","Code":"c-1"}'),
    timeMs: 1,
    failure: null,
  });

/** Imports the tests as one export file into `<folder>/monitors`, writing every file. */
async function importInto(
  exportTests: readonly object[],
  folder: string,
): Promise<IRunscopeImportOutcome> {
  const exportPath = join(directory, `${folder}.json`);
  writeFileSync(exportPath, JSON.stringify(exportTests));
  return createRunscopeImportService({
    clock,
    httpRequester: { send: () => Promise.reject(new Error('a file import sends nothing')) },
    generatorVersion: stainlexVersion,
  }).importRunscope({
    filePaths: [exportPath],
    bucketKey: null,
    tokenVariable: 'RUNSCOPE_ACCESS_TOKEN',
    apiBaseUrl: 'http://127.0.0.1:9',
    outputDirectory: join(directory, folder, 'monitors'),
    isDryRun: false,
    environment: {},
  });
}

/** Runs the named imported checks unedited through the real runner, recording every request sent. */
async function runImported(
  folder: string,
  names: string[],
  sent: IMonitorHttpRequest[],
): Promise<IMonitorRunReport> {
  const fakeClock = new FakeClock();
  const parts: IMonitorRunnerParts = {
    clock: fakeClock,
    monotonicClock: fakeClock,
    httpRequester: {
      send: (request) => {
        sent.push(request);
        return answer();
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
    fileSource: new NodeMonitorFileSource(),
    timer: new FakeTimer(fakeClock),
    yamlSourceService: createSourcePositionsModule().yamlSourceService,
    specPointerService: new SpecPointerService(),
    generatorVersion: '1.2.3',
    loadApiModel: { load: () => Promise.resolve(null) },
    validatorSource: new AjvCompilingValidatorSource(),
    runLease: new NoRunLease(),
    random: new GlobalRandom(),
  };
  return createMonitorRunner(parts).run(
    {
      checkDirectory: join(directory, folder, 'monitors'),
      statePath: join(directory, folder, 'state.json'),
      location: 'default',
      history: null,
      dashboard: null,
      includesDashboardExcerpts: true,
      names,
      isDueOnly: false,
      environmentName: null,
      label: null,
      concurrency: 4,
      runnerIntervalMs: null,
      runnerLabel: null,
      isNotifying: false,
      repositoryRoot: directory,
      reportPath: null,
      overlapSkippedByName: new Map(),
      hostTimeLimitMs: null,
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
  );
}

describe('an imported Runscope subtest runs with no edit (F48, 2026-12-12)', () => {
  it('passes, sending Basic auth built from the variables the subtest renamed', async () => {
    const imported = await importInto([createUser, getProject], 'whole');
    expect(imported.diagnostics).toEqual([]);
    expect(imported.fidelity.every(({ manual }) => manual === 0)).toBe(true);

    const sent: IMonitorHttpRequest[] = [];
    const report = await runImported('whole', ['list-orders'], sent);

    expect(report.diagnostics).toEqual([]);
    expect(report.checks.map(({ name, status }) => [name, status])).toEqual([
      ['list-orders', MonitorCheckStatus.passed],
    ]);
    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'POST https://api.example.test/sessions',
      'GET https://api.example.test/orders',
    ]);
    const credential = Buffer.from('owner@example.test:c-1', 'utf8').toString('base64');
    expect(sent[1]?.headers.authorization).toBe(`Basic ${credential}`);
  });

  it('fails a stub, and the check that uses it, at the placeholder step, sending nothing (fix round 3, M4)', async () => {
    const imported = await importInto([getProject], 'partial');
    expect(imported.diagnostics).toEqual([]);
    const stub = 'runscope-test-00000000-0000-4000-8000-0000000000a1';

    const sent: IMonitorHttpRequest[] = [];
    const report = await runImported('partial', [stub, 'list-orders'], sent);

    expect(sent).toEqual([]);
    expect(report.checks.map(({ name, status }) => [name, status])).toEqual([
      ['list-orders', MonitorCheckStatus.failed],
      [stub, MonitorCheckStatus.failed],
    ]);
    for (const check of report.checks) {
      expect(check.steps[0]?.label).toContain(`${stub} is a placeholder: import that test`);
      expect(check.steps[0]?.failure?.kind).toBe(MonitorFailureKind.unresolvedVariable);
    }
  });
});
