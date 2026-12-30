import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedRoute,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it } from 'vitest';

import { createAlertChannel } from '../alert-channel.wiring.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import { FakeClock, FakeTimer, HoldingTimer } from '../test-support/fake-time.spec-support.js';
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
import { PagerDutyAlertChannel } from './pagerduty.alert-channel.js';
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

/** One scripted server: each location's failing API, the Slack webhook and PagerDuty answering `pagerDuty` in turn. */
async function startFixture(
  pagerDuty: readonly number[] = Array<number>(10).fill(202),
): Promise<IScriptedServerHandle> {
  const answer = (status: number): IScriptedRoute['responses'][number] => ({
    action: ScriptedAction.respond,
    status,
    rawBody: '{}',
  });
  const failing = Array.from({ length: 10 }, () => answer(500));
  const handle = await scriptedServer.start([
    { method: 'GET', path: '/svc/a', responses: failing },
    { method: 'GET', path: '/svc/b', responses: failing },
    { method: 'POST', path: '/hooks/team', responses: failing.map(() => answer(200)) },
    { method: 'POST', path: '/v2/enqueue', responses: pagerDuty.map(answer) },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** A location's check directory: one Slack channel, a quorum of two, and check `a` of its own API every minute. */
function writeLocation(fixture: IScriptedServerHandle, location: string): string {
  return writeMonitorDirectory({
    'config.yml':
      'channels:\n  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }\n' +
      '  oncall: { pagerduty: { routingKey: "{{env.PD_KEY}}" }, default: true }\n' +
      'quorum: { minFailingLocations: 2 }\n',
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
        config.pagerduty === undefined
          ? createAlertChannel(name, config, {
              slackNotifier: new WebhookSlackNotifier(sender),
              httpRequester: sender,
              clock,
            })
          : new PagerDutyAlertChannel(
              name,
              config.pagerduty,
              sender,
              `${fixture.origin}/v2/enqueue`,
            ),
      timer,
    ),
    {
      clock,
      httpRequester: sender,
      timer: new HoldingTimer(),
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
      concurrency: 4,
      runnerIntervalMs: null,
      runnerLabel: null,
      isNotifying: true,
      repositoryRoot: directory,
      reportPath: null,
      overlapSkippedByName: new Map(),
      hostTimeLimitMs: null,
      location,
      history: 'shared-history',
      dashboard: null,
      includesDashboardExcerpts: true,
      environment: { HOOK_TEAM: `${fixture.origin}/hooks/team`, PD_KEY: 'pd-routing-key' },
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

/** Each delivery as `[kind, status, claimedBy]`. */
function summariseDeliveries(report: IMonitorRunReport): Array<Array<string | null>> {
  return (report.deliveries ?? []).map(({ kind, status, claimedBy }) => [kind, status, claimedBy]);
}

/** How many requests the fixture received at a path. */
function countPosts(fixture: IScriptedServerHandle, path: string): number {
  return fixture.listRecordedRequests().filter((request) => request.path === path).length;
}

const pagerDuty = AlertChannelKind.pagerduty;
const slack = AlertChannelKind.slack;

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

    expect(summariseDeliveries(aloneFailing)).toEqual([
      [pagerDuty, DeliveryStatus.notSent, null],
      [slack, DeliveryStatus.notSent, null],
    ]);
    expect(summariseDeliveries(quorumFailing)).toEqual([
      [pagerDuty, DeliveryStatus.sent, 'b'],
      [slack, DeliveryStatus.sent, 'b'],
    ]);
    expect(summariseDeliveries(sentElsewhere)).toEqual([
      [pagerDuty, DeliveryStatus.notSent, null],
      [pagerDuty, DeliveryStatus.deduplicated, 'b'],
      [slack, DeliveryStatus.notSent, null],
      [slack, DeliveryStatus.deduplicated, 'b'],
    ]);
    expect(countPosts(fixture, '/hooks/team')).toBe(1);
    expect(countPosts(fixture, '/v2/enqueue')).toBe(1);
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

    expect(summariseDeliveries(report)).toEqual([
      [pagerDuty, DeliveryStatus.sent, null],
      [slack, DeliveryStatus.sent, null],
    ]);
    expect(countPosts(fixture, '/hooks/team')).toBe(1);
    expect(report.diagnostics.map(({ code, severity }) => [code, severity])).toContainEqual([
      'Monitor/QuorumUnavailable',
      'warning',
    ]);
    expect(report.isFailing).toBe(true);
  });

  it('keeps the winner retrying its failed page and repeating Slack while failing, and nobody else', async () => {
    const fixture = await startFixture([500, 500, 500, 202]);
    const history = mkdtempSync(join(tmpdir(), 'stainlex-quorum-run-'));
    const store = new FileRunHistoryStore(history);
    const atA = writeLocation(fixture, 'a');
    const atB = writeLocation(fixture, 'b');

    await runAt(atA, 'a', fixture, store);
    const failedPage = await runAt(atB, 'b', fixture, store);
    const retried = await runAt(atB, 'b', fixture, store);
    const elsewhere = await runAt(atA, 'a', fixture, store);

    expect(summariseDeliveries(failedPage)).toEqual([
      [pagerDuty, DeliveryStatus.failed, 'b'],
      [slack, DeliveryStatus.sent, 'b'],
    ]);
    expect(summariseDeliveries(retried)).toEqual([
      [pagerDuty, DeliveryStatus.sent, 'b'],
      [slack, DeliveryStatus.sent, 'b'],
    ]);
    expect(summariseDeliveries(elsewhere)).toEqual([
      [pagerDuty, DeliveryStatus.notSent, null],
      [pagerDuty, DeliveryStatus.deduplicated, 'b'],
      [slack, DeliveryStatus.notSent, null],
      [slack, DeliveryStatus.deduplicated, 'b'],
    ]);
    expect(countPosts(fixture, '/v2/enqueue')).toBe(4);
    expect(countPosts(fixture, '/hooks/team')).toBe(2);
    const stateB = await new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).read(
      `${atB}/state.json`,
    );
    expect(stateB.state.checks[0]?.openIncidents).toEqual(['oncall']);
  });
});
