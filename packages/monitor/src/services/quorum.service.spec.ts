import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { QuorumAlertRole } from '../enums/quorum-alert-role.enum.js';
import { QuorumDecision } from '../enums/quorum-decision.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IQuorumOutcome } from '../interfaces/i-quorum-outcome.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import { FakeClock } from '../test-support/fake-time.spec-support.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { QuorumService } from './quorum.service.js';

const startedAt = new Date('2026-12-22T10:00:00.000Z');
const minuteMs = 60_000;

/** A file store whose claim writes fail, as a store with no create-only write or an outage does. */
class ClaimRefusingStore extends FileRunHistoryStore {
  override createClaim(): Promise<ClaimCreateOutcome> {
    return Promise.resolve(ClaimCreateOutcome.unavailable);
  }
}

/** A fresh history directory. */
function createHistory(): string {
  return mkdtempSync(join(tmpdir(), 'stainlex-quorum-'));
}

/** Check `a`'s result at this location. */
function resultOf(status: MonitorCheckStatus): IMonitorCheckResult {
  return {
    name: 'a',
    file: 'a.monitor.yml',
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

/** Another location's summary holding check `a`'s newest result, `ageMs` before this run. */
function summaryOf(
  location: string,
  status: MonitorCheckStatus,
  ageMs: number,
): IRunHistorySummary {
  const at = new Date(startedAt.getTime() - ageMs).toISOString();
  return {
    schemaVersion: 1,
    location,
    updatedAt: at,
    checks: [
      {
        name: 'a',
        recent: [{ startedAt: at, status, durationMs: 10 }],
        days: [],
        lastFailure: null,
        openClaim: null,
      },
    ],
  };
}

/** The completion scope of a run at `location` under `minFailingLocations`, its history in `history`. */
function scopeOf(
  location: string,
  history: string | null,
  minFailingLocations: number,
  previous: IMonitorState = { schemaVersion: 1, checks: [] },
): IRunCompletionScope {
  return {
    request: {
      checkDirectory: '.',
      statePath: 'state.json',
      names: [],
      isDueOnly: false,
      environmentName: null,
      label: null,
      runnerIntervalMs: minuteMs,
      runnerLabel: null,
      isNotifying: true,
      repositoryRoot: '.',
      reportPath: null,
      overlapSkippedByName: new Map(),
      location,
      history,
      environment: {},
      buildSource: {
        startDirectory: '.',
        configOverride: null,
        specOverrides: [],
        isVerbose: false,
        allowRemoteRefs: false,
      },
    },
    selected: [],
    previous,
    previousRevision: null,
    isStateUnreadable: false,
    settings: { quorum: { minFailingLocations } },
    isSettingsInvalid: false,
    links: {
      viewRunUrl: null,
      editCheckBaseUrl: null,
      editCheckPaths: new Map(),
      reportPath: null,
      runnerLabel: 'local',
      environmentName: null,
      redactionSet: { secrets: [] },
    },
  };
}

/** One location's run of check `a`: where, its own result, the state it read and the quorum (default 2). */
interface ISettleCase {
  location: string;
  status: MonitorCheckStatus;
  previous?: IMonitorState;
  minFailingLocations?: number;
}

/** Settles check `a` for one location's run, through `store`. */
function settle(
  store: FileRunHistoryStore,
  { location, status, previous, minFailingLocations = 2 }: ISettleCase,
): Promise<IQuorumOutcome | null> {
  const quorum = new QuorumService(() => store, new FakeClock(startedAt));
  return quorum.settle(
    {
      runId: `run-${location}`,
      location,
      label: 'monitor',
      startedAt,
      finishedAt: startedAt,
      results: [resultOf(status)],
      notifications: [],
      diagnostics: [],
    },
    scopeOf(location, 'history', minFailingLocations, previous),
    [{ checkName: 'a', intervalMs: minuteMs }],
  );
}

/** The previous state with check `a` having seen claim `seq`. */
function stateSeeing(seq: number): IMonitorState {
  return {
    schemaVersion: 1,
    checks: [
      {
        name: 'a',
        lastRunAt: startedAt.toISOString(),
        lastStatus: MonitorCheckStatus.failed,
        consecutiveFailures: 1,
        failingSince: startedAt.toISOString(),
        scheduleIntervalMs: minuteMs,
        lastClaimSeq: seq,
      },
    ],
  };
}

describe('QuorumService (F48 M17, task 1251)', () => {
  it('decides unknown when fewer fresh locations than minFailingLocations reported', async () => {
    const store = new FileRunHistoryStore(createHistory());
    await store.writeSummary(summaryOf('b', MonitorCheckStatus.failed, 3 * minuteMs), null);
    const quorum = new QuorumService(() => store, new FakeClock(startedAt));

    const tally = quorum.tallyCheck(
      resultOf(MonitorCheckStatus.failed),
      [summaryOf('b', MonitorCheckStatus.failed, 3 * minuteMs)],
      startedAt,
      { location: 'a', windowMs: 2 * minuteMs, minFailingLocations: 2 },
    );
    const outcome = await settle(store, { location: 'a', status: MonitorCheckStatus.failed });

    expect(tally).toEqual({
      decision: QuorumDecision.unknown,
      failingLocations: ['a'],
      freshLocations: ['a'],
    });
    expect(outcome?.verdicts).toEqual([
      { checkName: 'a', role: QuorumAlertRole.held, claim: null, problem: null },
    ]);
    expect(await store.latestClaim('a')).toBeNull();
  });

  it('decides failing at minFailingLocations fresh failures and passing below it with a pass', () => {
    const quorum = new QuorumService(
      () => new FileRunHistoryStore(createHistory()),
      new FakeClock(),
    );
    const rule = { location: 'a', windowMs: 2 * minuteMs, minFailingLocations: 2 };
    const others = [
      summaryOf('b', MonitorCheckStatus.failed, minuteMs),
      summaryOf('c', MonitorCheckStatus.passed, minuteMs),
    ];

    expect(quorum.tallyCheck(resultOf(MonitorCheckStatus.failed), others, startedAt, rule)).toEqual(
      {
        decision: QuorumDecision.failing,
        failingLocations: ['a', 'b'],
        freshLocations: ['a', 'b', 'c'],
      },
    );
    expect(
      quorum.tallyCheck(resultOf(MonitorCheckStatus.passed), others, startedAt, rule).decision,
    ).toBe(QuorumDecision.passing);
  });

  it('lets one of two racing locations create the claim', async () => {
    const store = new FileRunHistoryStore(createHistory());
    await store.writeSummary(summaryOf('a', MonitorCheckStatus.failed, minuteMs), null);
    await store.writeSummary(summaryOf('b', MonitorCheckStatus.failed, minuteMs), null);

    const outcomes = await Promise.all([
      settle(store, { location: 'a', status: MonitorCheckStatus.failed }),
      settle(store, { location: 'b', status: MonitorCheckStatus.failed }),
    ]);

    const roles = outcomes.map((outcome) => outcome?.verdicts[0]?.role).sort();
    expect(roles).toEqual([QuorumAlertRole.deduplicated, QuorumAlertRole.opened].sort());
    const claim = await store.latestClaim('a');
    expect(claim).toMatchObject({
      check: 'a',
      seq: 1,
      kind: AlertClaimKind.open,
      failingLocations: ['a', 'b'],
      freshLocations: ['a', 'b'],
    });
    const loser = outcomes.find(
      (outcome) => outcome?.verdicts[0]?.role === QuorumAlertRole.deduplicated,
    );
    expect(loser?.verdicts[0]?.claim?.location).toBe(claim?.location);
    expect(outcomes.flatMap((outcome) => outcome?.diagnostics ?? [])).toEqual([]);
  });

  it('alerts alone when the claim write fails', async () => {
    const store = new ClaimRefusingStore(createHistory());
    await store.writeSummary(summaryOf('b', MonitorCheckStatus.failed, minuteMs), null);

    const outcome = await settle(store, { location: 'a', status: MonitorCheckStatus.failed });

    expect(outcome?.verdicts[0]).toMatchObject({ role: QuorumAlertRole.alone, claim: null });
    expect(outcome?.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Monitor/QuorumUnavailable', 'warning'],
    ]);
    expect(outcome?.diagnostics[0]?.message).toContain('claim 1 cannot be written');
  });

  it('alerts alone when there is no shared history or a summary cannot be read', async () => {
    const quorum = new QuorumService(() => {
      throw new Error('no bucket');
    }, new FakeClock(startedAt));
    const input = {
      runId: 'run-a',
      label: 'monitor',
      startedAt,
      finishedAt: startedAt,
      results: [resultOf(MonitorCheckStatus.failed)],
      notifications: [],
      diagnostics: [],
    };

    const withoutHistory = await quorum.settle(input, scopeOf('a', null, 2), []);
    const unbuilt = await quorum.settle(input, scopeOf('a', 'history', 2), []);

    expect(withoutHistory?.verdicts[0]?.role).toBe(QuorumAlertRole.alone);
    expect(withoutHistory?.diagnostics[0]?.message).toContain('no --history');
    expect(unbuilt?.verdicts[0]?.role).toBe(QuorumAlertRole.alone);
    expect(unbuilt?.diagnostics[0]?.message).toContain('no bucket');
  });

  it('resolves only through a resolve claim', async () => {
    const store = new FileRunHistoryStore(createHistory());
    await store.writeSummary(summaryOf('b', MonitorCheckStatus.failed, minuteMs), null);
    await store.writeSummary(summaryOf('c', MonitorCheckStatus.passed, minuteMs), null);
    const opened = await settle(store, { location: 'a', status: MonitorCheckStatus.failed });
    const openState = stateSeeing(1);

    // a passes while b still fails: one failing location is below the quorum of 2, so the incident resolves, once.
    const resolving = await Promise.all([
      settle(store, { location: 'a', status: MonitorCheckStatus.passed, previous: openState }),
      settle(store, { location: 'c', status: MonitorCheckStatus.passed, previous: openState }),
    ]);
    // b still fails: it never resolves, and finds the resolve another location claimed.
    const stillFailing = await settle(store, {
      location: 'b',
      status: MonitorCheckStatus.failed,
      previous: openState,
    });

    expect(opened?.verdicts[0]?.role).toBe(QuorumAlertRole.opened);
    expect(resolving.map((outcome) => outcome?.verdicts[0]?.role).sort()).toEqual(
      [QuorumAlertRole.deduplicated, QuorumAlertRole.resolved].sort(),
    );
    expect(stillFailing?.verdicts[0]?.role).toBe(QuorumAlertRole.held);
    const claim: IAlertClaim | null = await store.latestClaim('a');
    expect(claim).toMatchObject({ seq: 2, kind: AlertClaimKind.resolve });
  });

  it('notes the claim seen in the next state', async () => {
    const store = new FileRunHistoryStore(createHistory());
    await store.writeSummary(summaryOf('b', MonitorCheckStatus.failed, minuteMs), null);
    const outcome = await settle(store, { location: 'a', status: MonitorCheckStatus.failed });
    const quorum = new QuorumService(() => store, new FakeClock(startedAt));

    const next = quorum.applyClaimsToState(stateSeeing(0), outcome);

    expect(next.checks[0]?.lastClaimSeq).toBe(1);
    expect(quorum.applyClaimsToState(stateSeeing(4), null).checks[0]?.lastClaimSeq).toBe(4);
  });

  it('behaves as today with minFailingLocations 1', async () => {
    const store = new FileRunHistoryStore(createHistory());
    await store.writeSummary(summaryOf('b', MonitorCheckStatus.failed, minuteMs), null);

    expect(
      await settle(store, {
        location: 'a',
        status: MonitorCheckStatus.failed,
        minFailingLocations: 1,
      }),
    ).toBeNull();
    expect(await store.latestClaim('a')).toBeNull();
  });
});
