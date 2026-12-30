import { describe, expect, it } from 'vitest';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import { QuorumAlertRole } from '../enums/quorum-alert-role.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IAlertRoute } from '../interfaces/i-alert-route.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IQuorumOutcome } from '../interfaces/i-quorum-outcome.js';
import { QuorumAlertScopeService } from './quorum-alert-scope.service.js';

const startedAt = '2026-12-22T10:00:00.000Z';
const scopes = new QuorumAlertScopeService();

/** A result of check `name`. */
function resultOf(name: string, status: MonitorCheckStatus): IMonitorCheckResult {
  return {
    name,
    file: `${name}.monitor.yml`,
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 10,
    steps: [],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

/** A claim of check `check` by location `b`. */
function claimOf(check: string, seq: number, kind: AlertClaimKind): IAlertClaim {
  return {
    check,
    seq,
    kind,
    location: 'b',
    claimedAt: startedAt,
    runId: 'run-b',
    failingLocations: ['a', 'b'],
    freshLocations: ['a', 'b'],
  };
}

/** The outcome at location `a` with one verdict per check. */
function outcomeOf(...verdicts: IQuorumOutcome['verdicts']): IQuorumOutcome {
  return { location: 'a', verdicts, diagnostics: [] };
}

/** The scope of a channel `oncall` carrying checks `opened`, `resolved`, `held` and `chatty` (every-run). */
function scopeOf(): IAlertScope {
  return {
    report: {
      schemaVersion: 1,
      label: 'monitor',
      startedAt,
      finishedAt: startedAt,
      isFailing: true,
      checks: [
        resultOf('chatty', MonitorCheckStatus.failed),
        resultOf('held', MonitorCheckStatus.failed),
        resultOf('opened', MonitorCheckStatus.failed),
        resultOf('resolved', MonitorCheckStatus.passed),
      ],
      notifications: [],
      diagnostics: [],
    },
    transitions: [
      {
        checkName: 'held',
        isRecovered: false,
        isNewlyFailing: false,
        failedRuns: 0,
        failingSince: null,
        missedRuns: 3,
        lastRunAt: null,
        gapMs: null,
        intervalMs: null,
      },
    ],
    checkNames: ['chatty', 'held', 'opened', 'resolved'],
    notifyModes: [
      MonitorNotifyMode.everyRun,
      MonitorNotifyMode.failures,
      MonitorNotifyMode.failures,
      MonitorNotifyMode.failures,
    ],
    previous: {
      schemaVersion: 1,
      checks: [
        {
          name: 'opened',
          lastRunAt: startedAt,
          lastStatus: MonitorCheckStatus.failed,
          consecutiveFailures: 4,
          failingSince: startedAt,
          scheduleIntervalMs: 60_000,
        },
      ],
    },
    links: {
      viewRunUrl: null,
      editCheckBaseUrl: null,
      editCheckPaths: new Map(),
      reportPath: null,
      runnerLabel: 'local',
      environmentName: null,
      redactionSet: { secrets: [] },
    },
    environment: {},
  };
}

const outcome = outcomeOf(
  { checkName: 'chatty', role: QuorumAlertRole.held, claim: null, problem: null },
  { checkName: 'held', role: QuorumAlertRole.held, claim: null, problem: null },
  {
    checkName: 'opened',
    role: QuorumAlertRole.opened,
    claim: claimOf('opened', 1, AlertClaimKind.open),
    problem: null,
  },
  {
    checkName: 'resolved',
    role: QuorumAlertRole.resolved,
    claim: claimOf('resolved', 2, AlertClaimKind.resolve),
    problem: null,
  },
);

/** A PagerDuty channel carrying checks `opened` and `other`. */
const pagerDutyRoute: IAlertRoute = {
  name: 'oncall',
  kind: AlertChannelKind.pagerduty,
  config: { pagerduty: { routingKey: '{{env.PD}}' } },
  checkNames: ['opened', 'other'],
  notifyModes: [MonitorNotifyMode.failures, MonitorNotifyMode.failures],
};

describe('QuorumAlertScopeService (F48 M17, task 1251)', () => {
  it('leaves the scope and the deliveries as they are with no quorum', () => {
    const scope = scopeOf();
    expect(scopes.scopeRoute('oncall', null, scope)).toBe(scope);
    expect(scopes.stampDeliveries([], pagerDutyRoute, null)).toEqual([]);
  });

  it('presents an opened check as newly failing, a resolved one as recovered and drops a held one', () => {
    const presented = scopes.scopeRoute('oncall', outcome, scopeOf());

    expect(presented.checkNames).toEqual(['chatty', 'opened', 'resolved']);
    expect(
      presented.transitions.map(({ checkName, isNewlyFailing, isRecovered }) => [
        checkName,
        isNewlyFailing,
        isRecovered,
      ]),
    ).toEqual([
      ['opened', true, false],
      ['resolved', false, true],
    ]);
    expect(presented.transitions[0]?.failingSince?.toISOString()).toBe(startedAt);
    const previous = new Map(presented.previous.checks.map((entry) => [entry.name, entry]));
    expect(previous.has('opened')).toBe(false);
    expect(previous.get('resolved')?.openIncidents).toEqual(['oncall']);
    expect(previous.get('chatty')).toMatchObject({ openIncidents: ['oncall'] });
    expect(previous.get('chatty')?.consecutiveFailures).toBeGreaterThan(0);
  });

  it('stamps what this location claimed and records what another location sent', () => {
    const sent: IDeliveryResult = {
      channel: 'oncall',
      kind: AlertChannelKind.pagerduty,
      event: AlertEventKind.trigger,
      checks: ['opened'],
      status: DeliveryStatus.sent,
      attempts: 1,
      httpStatus: 202,
      reason: null,
      claimedBy: null,
    };
    const withOther = outcomeOf(...outcome.verdicts, {
      checkName: 'other',
      role: QuorumAlertRole.deduplicated,
      claim: claimOf('other', 1, AlertClaimKind.open),
      problem: null,
    });

    expect(scopes.stampDeliveries([sent], pagerDutyRoute, withOther)).toEqual([
      { ...sent, claimedBy: 'a' },
      {
        channel: 'oncall',
        kind: AlertChannelKind.pagerduty,
        event: AlertEventKind.trigger,
        checks: ['other'],
        status: DeliveryStatus.deduplicated,
        attempts: 0,
        httpStatus: null,
        reason: null,
        claimedBy: 'b',
      },
    ]);
  });
});
