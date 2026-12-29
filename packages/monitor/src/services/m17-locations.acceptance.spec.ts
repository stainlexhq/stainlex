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
import type { IPagerDutyEvent } from '../interfaces/i-pagerduty-event.js';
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
const locations = ['a', 'b', 'c'] as const;
const routingKey = 'pd-routing-key-0123456789abcdef';
/** Time between two runs: well inside the quorum's freshness window for a one-minute check. */
const runGapMs = 5000;

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** A shared store whose claim writes fail. */
class ClaimRefusingStore extends FileRunHistoryStore {
  override createClaim(): Promise<ClaimCreateOutcome> {
    return Promise.resolve(ClaimCreateOutcome.unavailable);
  }
}

/** A shared store that cannot be read. */
class UnreadableStore extends FileRunHistoryStore {
  override listSummaries(): ReturnType<FileRunHistoryStore['listSummaries']> {
    return Promise.reject(new Error('store down'));
  }
}

/** One scripted server: each location's API (the statuses it answers in turn), Slack and PagerDuty. */
async function startFixture(
  apiStatuses: readonly number[],
  statusesByLocation: ReadonlyMap<string, readonly number[]> = new Map(),
): Promise<IScriptedServerHandle> {
  const answer = (status: number): IScriptedRoute['responses'][number] => ({
    action: ScriptedAction.respond,
    status,
    rawBody: '{}',
  });
  const repeat = (status: number): IScriptedRoute['responses'] =>
    Array.from({ length: 10 }, () => answer(status));
  const handle = await scriptedServer.start([
    ...locations.map((location) => ({
      method: 'GET',
      path: `/svc/${location}`,
      responses: (statusesByLocation.get(location) ?? apiStatuses).map(answer),
    })),
    { method: 'POST', path: '/hooks/team', responses: repeat(200) },
    { method: 'POST', path: '/v2/enqueue', responses: repeat(202) },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** A location's check directory: Slack and PagerDuty channels, a quorum of two, check `a` of its own API. */
function writeLocation(fixture: IScriptedServerHandle, location: string): string {
  return writeMonitorDirectory({
    'config.yml': `channels:
  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }
  oncall: { pagerduty: { routingKey: "{{env.PD_KEY}}", dedupKeyPrefix: stx }, default: true }
quorum: { minFailingLocations: 2 }
`,
    'a.monitor.yml': `name: a\nschedule: { every: 1m }\nsteps:\n  - request:\n      method: GET\n      url: ${fixture.origin}/svc/${location}\n    assert:\n      - source: status\n        is: equals\n        value: 200\n`,
  });
}

/** The three locations over one shared fake store and one fake clock. */
class Locations {
  readonly clock = new FakeClock(new Date('2026-12-22T10:00:00.000Z'));
  private readonly directories = new Map<string, string>();

  constructor(
    private readonly fixture: IScriptedServerHandle,
    private readonly store: FileRunHistoryStore,
  ) {
    for (const location of locations) {
      this.directories.set(location, writeLocation(fixture, location));
    }
  }

  /**
   * Lets time pass with no run anywhere, so every earlier result goes stale.
   *
   * @param durationMs - how long.
   */
  idle(durationMs: number): void {
    this.clock.advance(durationMs);
  }

  /** One run at a location, a few seconds after the previous run anywhere. */
  async runAt(location: string): Promise<IMonitorRunReport> {
    this.clock.advance(runGapMs);
    const directory = this.directories.get(location) ?? '';
    const timer = new FakeTimer(this.clock);
    const sender = new LoopbackOnlyHttpRequester(new NodeHttpRequester(this.clock));
    const service = new MonitorRunService(
      buildCheckFileLoader(),
      new CheckRunService(
        new StepExecutorService(
          sender,
          timer,
          new RefusingScriptSandbox(),
          new SpecPointerService(),
        ),
        timer,
        this.clock,
        '1.2.3',
      ),
      new NotificationService(
        (name, config) =>
          config.pagerduty === undefined
            ? createAlertChannel(name, config, {
                slackNotifier: new WebhookSlackNotifier(sender),
                httpRequester: sender,
                clock: this.clock,
              })
            : new PagerDutyAlertChannel(
                name,
                config.pagerduty,
                sender,
                `${this.fixture.origin}/v2/enqueue`,
              ),
        timer,
      ),
      {
        clock: this.clock,
        httpRequester: sender,
        timer: new HoldingTimer(),
        random: new GlobalRandom(),
        stateStore: new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()),
        createRunHistoryStore: (): FileRunHistoryStore => this.store,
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
        environment: { HOOK_TEAM: `${this.fixture.origin}/hooks/team`, PD_KEY: routingKey },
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
}

/** A fresh shared store directory. */
function newStore<T extends FileRunHistoryStore>(create: new (directory: string) => T): T {
  return new create(mkdtempSync(join(tmpdir(), 'stainlex-locations-')));
}

/** Each delivery as `[kind, event, status, claimedBy]`. */
function summariseDeliveries(report: IMonitorRunReport): Array<Array<string | null>> {
  return (report.deliveries ?? []).map(({ kind, event, status, claimedBy }) => [
    kind,
    event,
    status,
    claimedBy,
  ]);
}

/** How many Slack messages the fixture received. */
function countSlackPosts(fixture: IScriptedServerHandle): number {
  return fixture.listRecordedRequests().filter(({ path }) => path === '/hooks/team').length;
}

/** The PagerDuty events the fixture received, in order. */
function readPagerDutyEvents(fixture: IScriptedServerHandle): IPagerDutyEvent[] {
  return fixture
    .listRecordedRequests()
    .filter(({ path }) => path === '/v2/enqueue')
    .map(({ body }) => JSON.parse(body) as IPagerDutyEvent);
}

/** The delivery statuses of one channel kind in a report. */
function statusesOf(report: IMonitorRunReport, kind: AlertChannelKind): DeliveryStatus[] {
  return (report.deliveries ?? [])
    .filter((delivery) => delivery.kind === kind)
    .map(({ status }) => status);
}

/** The loser of a claim sent nothing on the channel and recorded the winner's send as `deduplicated`. */
function expectDeduplicated(report: IMonitorRunReport, kind: AlertChannelKind): void {
  const statuses = statusesOf(report, kind);
  expect(statuses).toContain(DeliveryStatus.deduplicated);
  expect(statuses).not.toContain(DeliveryStatus.sent);
}

describe('several locations, one alert (F48 M17, task 1252)', () => {
  it('m17-locations-acceptance-1: one failing location sends nothing, two send one trigger and one Slack message, recovery sends one resolve', async () => {
    const fixture = await startFixture([500, 200]);
    const sites = new Locations(fixture, newStore(FileRunHistoryStore));

    const firstFailing = await sites.runAt('a');
    expect(countSlackPosts(fixture)).toBe(0);
    expect(readPagerDutyEvents(fixture)).toEqual([]);
    expect(firstFailing.deliveries?.every(({ status }) => status === DeliveryStatus.notSent)).toBe(
      true,
    );

    const quorumReached = await sites.runAt('b');
    const lateFailing = await sites.runAt('c');
    expect(statusesOf(quorumReached, AlertChannelKind.slack)).toEqual([DeliveryStatus.sent]);
    expect(statusesOf(quorumReached, AlertChannelKind.pagerduty)).toEqual([DeliveryStatus.sent]);
    expectDeduplicated(lateFailing, AlertChannelKind.slack);
    expectDeduplicated(lateFailing, AlertChannelKind.pagerduty);
    expect(countSlackPosts(fixture)).toBe(1);
    expect(readPagerDutyEvents(fixture).map((event) => event.event_action)).toEqual(['trigger']);

    // a recovers first, but b and c still fail: the quorum still holds, nothing is sent
    await sites.runAt('a');
    expect(countSlackPosts(fixture)).toBe(1);
    const recovered = await sites.runAt('b');
    const recoveredLate = await sites.runAt('c');

    expect(statusesOf(recovered, AlertChannelKind.slack)).toEqual([DeliveryStatus.sent]);
    expect(statusesOf(recovered, AlertChannelKind.pagerduty)).toEqual([DeliveryStatus.sent]);
    expectDeduplicated(recoveredLate, AlertChannelKind.slack);
    expectDeduplicated(recoveredLate, AlertChannelKind.pagerduty);
    expect(countSlackPosts(fixture)).toBe(2);
    expect(readPagerDutyEvents(fixture).map((event) => event.event_action)).toEqual([
      'trigger',
      'resolve',
    ]);
    expect(new Set(readPagerDutyEvents(fixture).map((event) => event.dedup_key))).toEqual(
      new Set(['stx/a']),
    );
    expect(summariseDeliveries(recovered).every(([, , , claimedBy]) => claimedBy === 'b')).toBe(
      true,
    );
  });

  it('sends a change once even after a location missed runs and holds an older claim', async () => {
    const fixture = await startFixture(
      [],
      new Map([
        ['a', [500, 500]],
        ['b', [500, 500]],
        ['c', [500, 200]],
      ]),
    );
    const sites = new Locations(fixture, newStore(FileRunHistoryStore));

    // every location fails and the quorum opens the incident (b claims it; c saw the claim)
    for (const location of locations) {
      await sites.runAt(location);
    }
    // a and b miss their runs; c, the only fresh location, passes and resolves
    sites.idle(3 * 60 * 1000);
    const resolved = await sites.runAt('c');
    expect(statusesOf(resolved, AlertChannelKind.slack)).toEqual([DeliveryStatus.sent]);
    // a and b, still holding the first claim, fail again: exactly one new trigger
    sites.idle(3 * 60 * 1000);
    const secondOpen = await sites.runAt('a');
    const secondOpenLate = await sites.runAt('b');

    expect(statusesOf(secondOpen, AlertChannelKind.slack)).not.toContain(DeliveryStatus.sent);
    expect(statusesOf(secondOpenLate, AlertChannelKind.slack)).toEqual([DeliveryStatus.sent]);
    expect(statusesOf(secondOpenLate, AlertChannelKind.pagerduty)).toEqual([DeliveryStatus.sent]);
    expect(countSlackPosts(fixture)).toBe(3);
    expect(readPagerDutyEvents(fixture).map((event) => event.event_action)).toEqual([
      'trigger',
      'resolve',
      'trigger',
    ]);
  });

  it('sends one dedup key from every location', async () => {
    const fixture = await startFixture([500, 200]);
    const sites = new Locations(fixture, newStore(FileRunHistoryStore));

    for (const location of locations) {
      await sites.runAt(location);
    }

    const events = readPagerDutyEvents(fixture);
    expect(events.map((event) => event.event_action)).toEqual(['trigger']);
    expect(new Set(events.map((event) => event.dedup_key))).toEqual(new Set(['stx/a']));
  });

  it('m17-locations-acceptance-2: with claims unavailable each location alerts alone and says so', async () => {
    const fixture = await startFixture([500, 500]);
    const sites = new Locations(fixture, newStore(ClaimRefusingStore));

    const reports = [await sites.runAt('a')];
    reports.push(await sites.runAt('b'), await sites.runAt('c'), await sites.runAt('a'));

    const sentByRun = reports.map((report) => statusesOf(report, AlertChannelKind.slack));
    expect(sentByRun.flat().filter((status) => status === DeliveryStatus.sent)).toHaveLength(3);
    expect(countSlackPosts(fixture)).toBe(3);
    expect(readPagerDutyEvents(fixture).map((event) => event.event_action)).toEqual([
      'trigger',
      'trigger',
      'trigger',
    ]);
    const codes = reports.flatMap(({ diagnostics }) => diagnostics.map(({ code }) => code));
    expect(codes).toContain('Monitor/QuorumUnavailable');
  });

  it('never silences an alert when the shared store cannot be read', async () => {
    const fixture = await startFixture([500]);
    const sites = new Locations(fixture, newStore(UnreadableStore));

    const report = await sites.runAt('a');

    expect(statusesOf(report, AlertChannelKind.slack)).toEqual([DeliveryStatus.sent]);
    expect(statusesOf(report, AlertChannelKind.pagerduty)).toEqual([DeliveryStatus.sent]);
    expect(countSlackPosts(fixture)).toBe(1);
    expect(report.diagnostics.map(({ code }) => code)).toContain('Monitor/QuorumUnavailable');
  });
});
