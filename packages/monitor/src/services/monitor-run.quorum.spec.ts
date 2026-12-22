import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it } from 'vitest';

import { createAlertChannel } from '../alert-channel.wiring.js';
import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalRandom } from './global.random.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';
import { MonitorRunService } from './monitor-run.service.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { NotificationService } from './notification.service.js';
import { StepExecutorService } from './step-executor.service.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';

const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** A file store whose claim writes fail. */
class ClaimRefusingStore extends FileRunHistoryStore {
  override createClaim(): Promise<ClaimCreateOutcome> {
    return Promise.resolve(ClaimCreateOutcome.unavailable);
  }
}

/** One scripted server: each location's failing API and the Slack webhook. */
async function startFixture(): Promise<IScriptedServerHandle> {
  const failing = Array.from({ length: 10 }, () => ({
    action: ScriptedAction.respond,
    status: 500,
    rawBody: '{}',
  }));
  const accepted = failing.map((answer) => ({ ...answer, status: 200 }));
  const handle = await scriptedServer.start([
    { method: 'GET', path: '/svc/a', responses: failing },
    { method: 'GET', path: '/svc/b', responses: failing },
    { method: 'POST', path: '/hooks/team', responses: accepted },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** A location's check directory: one Slack channel, a quorum of two, and check `a` of its own API every minute. */
function writeLocation(fixture: IScriptedServerHandle, location: string): string {
  return writeMonitorDirectory({
    'config.yml':
      'channels:\n  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }\nquorum: { minFailingLocations: 2 }\n',
    'a.monitor.yml': `name: a\nschedule: { every: 1m }\nsteps:\n  - request:\n      method: GET\n      url: ${fixture.origin}/svc/${location}\n    assert:\n      - source: status\n        is: equals\n        value: 200\n`,
  });
}

/** One run at a location, its state in its directory and its history in the shared store. */
async function runAt(
  directory: string,
  location: string,
  fixture: IScriptedServerHandle,
  store: FileRunHistoryStore,
): Promise<IMonitorRunReport> {
  const clock = new FakeClock(new Date('2026-12-22T10:00:00.000Z'));
  const timer = new FakeTimer(clock);
  const sender = new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock));
  const service = new MonitorRunService(
    buildCheckFileLoader(),
    new CheckRunService(
      new StepExecutorService(sender, timer, new RefusingScriptSandbox(), new SpecPointerService()),
      timer,
      clock,
      '1.2.3',
    ),
    new NotificationService(
      (name, config) =>
        createAlertChannel(name, config, {
          slackNotifier: new WebhookSlackNotifier(sender),
          httpRequester: sender,
          clock,
        }),
      timer,
    ),
    {
      clock,
      httpRequester: sender,
      random: new GlobalRandom(),
      stateStore: new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()),
      createRunHistoryStore: (): FileRunHistoryStore => store,
      reportStore: new FileRunReportStore(),
      loadApiModel: { load: (): Promise<null> => Promise.resolve(null) },
      validatorSource: new AjvCompilingValidatorSource(),
    },
  );
  return service.run(
    {
      checkDirectory: directory,
      statePath: `${directory}/state.json`,
      names: [],
      isDueOnly: false,
      environmentName: null,
      label: null,
      runnerIntervalMs: null,
      runnerLabel: null,
      isNotifying: true,
      repositoryRoot: directory,
      reportPath: null,
      overlapSkippedByName: new Map(),
      location,
      history: 'shared-history',
      environment: { HOOK_TEAM: `${fixture.origin}/hooks/team` },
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

/** Each delivery as `[status, claimedBy]`. */
function summariseDeliveries(report: IMonitorRunReport): Array<Array<string | null>> {
  return (report.deliveries ?? []).map(({ status, claimedBy }) => [status, claimedBy]);
}

/** How many Slack messages the fixture received. */
function countSlackPosts(fixture: IScriptedServerHandle): number {
  return fixture.listRecordedRequests().filter(({ path }) => path === '/hooks/team').length;
}

describe('MonitorRunService under a quorum (F48 M17, task 1251)', () => {
  it('sends a change once, from the location whose claim won, and nothing for one location failing', async () => {
    const fixture = await startFixture();
    const history = mkdtempSync(join(tmpdir(), 'stainlex-quorum-run-'));
    const store = new FileRunHistoryStore(history);
    const atA = writeLocation(fixture, 'a');
    const atB = writeLocation(fixture, 'b');

    const aloneFailing = await runAt(atA, 'a', fixture, store);
    const quorumFailing = await runAt(atB, 'b', fixture, store);
    const sentElsewhere = await runAt(atA, 'a', fixture, store);

    expect(summariseDeliveries(aloneFailing)).toEqual([[DeliveryStatus.notSent, null]]);
    expect(summariseDeliveries(quorumFailing)).toEqual([[DeliveryStatus.sent, 'b']]);
    expect(summariseDeliveries(sentElsewhere)).toEqual([
      [DeliveryStatus.notSent, null],
      [DeliveryStatus.deduplicated, 'b'],
    ]);
    expect(countSlackPosts(fixture)).toBe(1);
    const stateB = await new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).read(
      `${atB}/state.json`,
    );
    expect(stateB.state.checks[0]?.lastClaimSeq).toBe(1);
    const summary = await store.readSummary('b');
    expect(summary.summary?.checks[0]?.openClaim).toBe(1);
    expect(
      [...aloneFailing.diagnostics, ...quorumFailing.diagnostics].map(({ code }) => code),
    ).not.toContain('Monitor/QuorumUnavailable');
  });

  it('alerts alone, with Monitor/QuorumUnavailable, when the claim cannot be written', async () => {
    const fixture = await startFixture();
    const history = mkdtempSync(join(tmpdir(), 'stainlex-quorum-run-'));
    await runAt(writeLocation(fixture, 'a'), 'a', fixture, new FileRunHistoryStore(history));

    const report = await runAt(
      writeLocation(fixture, 'b'),
      'b',
      fixture,
      new ClaimRefusingStore(history),
    );

    expect(summariseDeliveries(report)).toEqual([[DeliveryStatus.sent, null]]);
    expect(countSlackPosts(fixture)).toBe(1);
    expect(report.diagnostics.map(({ code, severity }) => [code, severity])).toContainEqual([
      'Monitor/QuorumUnavailable',
      'warning',
    ]);
    expect(report.isFailing).toBe(true);
  });
});
