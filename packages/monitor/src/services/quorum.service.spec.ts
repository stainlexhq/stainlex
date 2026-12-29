import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import { PagerDutyEventStatus } from '../enums/pagerduty-event-status.enum.js';
import { QuorumAlertRole } from '../enums/quorum-alert-role.enum.js';
import { QuorumDecision } from '../enums/quorum-decision.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IQuorumOutcome } from '../interfaces/i-quorum-outcome.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { ITimer } from '../ports/timer.port.js';
import { FakeClock, FakeTimer, HoldingTimer } from '../test-support/fake-time.spec-support.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { QuorumService } from './quorum.service.js';

const origin = Date.parse('2026-12-22T10:00:00.000Z');
const minuteMs = 60_000;

/** A file store whose claim writes fail, as a store with no create-only write or an outage does. */
class ClaimRefusingStore extends FileRunHistoryStore {
  override createClaim(): Promise<ClaimCreateOutcome> {
    return Promise.resolve(ClaimCreateOutcome.unavailable);
  }
}

/** A file store whose summaries never answer, as a hung bucket does. */
class HangingStore extends FileRunHistoryStore {
  override listSummaries(): Promise<IRunHistorySummaryRead[]> {
    return new Promise(() => undefined);
  }
}

/** A fresh history directory. */
function createHistory(): string {
  return mkdtempSync(join(tmpdir(), 'stainlex-quorum-'));
}

/** Check `a`'s result at a location. */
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

/** The completion scope of a run at `location` under `minFailingLocations`, its history in `history`. */
function scopeOf(
  location: string,
  history: string | null,
  minFailingLocations: number,
  previous: IMonitorState,
): IRunCompletionScope {
  return {
    request: {
      checkDirectory: '.',
      statePath: 'state.json',
      names: [],
      isDueOnly: false,
      environmentName: null,
      label: null,
      concurrency: 4,
      runnerIntervalMs: minuteMs,
      runnerLabel: null,
      isNotifying: true,
      repositoryRoot: '.',
      reportPath: null,
      overlapSkippedByName: new Map(),
      hostTimeLimitMs: null,
      location,
      history,
      dashboard: null,
      includesDashboardExcerpts: true,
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
    loadedCheckNames: [],
    schedulesByCheck: new Map(),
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

/** One location's run of check `a`: where, when (minutes from the origin) and its own result. */
interface ILocationRun {
  location: string;
  minute: number;
  status: MonitorCheckStatus;
}

/**
 * Several locations sharing one store, each keeping its own state, and writing its summary after each run as the
 * run history does: the newest result and the newest claim it has seen.
 */
class LocationsRig {
  readonly states = new Map<string, IMonitorState>();

  /**
   * @param store - the shared store.
   * @param minFailingLocations - the quorum.
   * @param timer - bounds the quorum; it never fires by default.
   */
  constructor(
    readonly store: FileRunHistoryStore,
    private readonly minFailingLocations = 2,
    private readonly timer: ITimer = new HoldingTimer(),
  ) {}

  /** Runs check `a` at a location: settles the quorum, then keeps the state and writes the summary. */
  async run({ location, minute, status }: ILocationRun): Promise<IQuorumOutcome | null> {
    const startedAt = new Date(origin + minute * minuteMs);
    const quorum = new QuorumService(() => this.store, new FakeClock(startedAt), this.timer);
    const previous = this.states.get(location) ?? { schemaVersion: 1, checks: [] };
    const outcome = await quorum.settle(
      {
        runId: `run-${location}-${minute}`,
        location,
        label: 'monitor',
        startedAt,
        finishedAt: startedAt,
        results: [resultOf(status)],
        notifications: [],
        diagnostics: [],
      },
      scopeOf(location, 'history', this.minFailingLocations, previous),
      [{ checkName: 'a', intervalMs: minuteMs }],
      new AbortController().signal,
    );
    const next = quorum.applyClaimsToState(this.nextState(previous, startedAt, status), outcome);
    this.states.set(location, next);
    await this.store.writeSummary(this.summaryOf(location, startedAt, status, next), null);
    return outcome;
  }

  /** Check `a`'s state entry after a run, the claim it saw carried over. */
  private nextState(
    previous: IMonitorState,
    startedAt: Date,
    status: MonitorCheckStatus,
  ): IMonitorState {
    const before = previous.checks[0];
    const isPassing = status === MonitorCheckStatus.passed;
    return {
      schemaVersion: 1,
      checks: [
        {
          name: 'a',
          lastRunAt: startedAt.toISOString(),
          lastStatus: status,
          consecutiveFailures: isPassing ? 0 : (before?.consecutiveFailures ?? 0) + 1,
          failingSince: isPassing ? null : (before?.failingSince ?? startedAt.toISOString()),
          scheduleIntervalMs: minuteMs,
          ...(before?.lastClaimSeq === undefined ? {} : { lastClaimSeq: before.lastClaimSeq }),
        },
      ],
    };
  }

  /** The location's summary: its newest result and the newest claim its state has seen. */
  private summaryOf(
    location: string,
    startedAt: Date,
    status: MonitorCheckStatus,
    state: IMonitorState,
  ): IRunHistorySummary {
    const seq = state.checks[0]?.lastClaimSeq;
    return {
      schemaVersion: 1,
      location,
      updatedAt: startedAt.toISOString(),
      checks: [
        {
          name: 'a',
          recent: [{ startedAt: startedAt.toISOString(), status, durationMs: 10 }],
          days: [],
          lastFailure: null,
          openClaim: null,
          ...(seq === undefined ? {} : { lastClaimSeq: seq }),
        },
      ],
    };
  }
}

/** The role a run gave check `a`. */
function roleOf(outcome: IQuorumOutcome | null): QuorumAlertRole | undefined {
  return outcome?.verdicts[0]?.role;
}

/** Every claim of check `a`, oldest first, as `[seq, kind, location]`. */
async function listClaims(store: FileRunHistoryStore): Promise<Array<Array<string | number>>> {
  const claims = await store.readClaims('a', 20);
  return claims.reverse().map(({ seq, kind, location }) => [seq, kind, location]);
}

const failed = MonitorCheckStatus.failed;
const passed = MonitorCheckStatus.passed;

describe('QuorumService (F48 M17, task 1251)', () => {
  it('decides unknown when fewer fresh locations than minFailingLocations reported', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()));
    await rig.run({ location: 'b', minute: 0, status: failed });
    const quorum = new QuorumService(() => rig.store, new FakeClock(), new HoldingTimer());

    const outcome = await rig.run({ location: 'a', minute: 3, status: failed });

    expect(
      quorum.tallyCheck(
        resultOf(failed),
        [(await rig.store.readSummary('b')).summary].flatMap((summary) => summary ?? []),
        new Date(origin + 3 * minuteMs),
        { location: 'a', windowMs: 2 * minuteMs, minFailingLocations: 2 },
      ),
    ).toEqual({ decision: QuorumDecision.unknown, failingLocations: ['a'], freshLocations: ['a'] });
    expect(roleOf(outcome)).toBe(QuorumAlertRole.held);
    expect(await rig.store.latestClaim('a')).toBeNull();
  });

  it('holds a check this location did not run: it claims nothing and ends nothing (F50 task 1704)', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()));
    await rig.run({ location: 'b', minute: 0, status: failed });
    const unanswered = await rig.run({
      location: 'a',
      minute: 0,
      status: MonitorCheckStatus.notRun,
    });
    expect(roleOf(unanswered)).toBe(QuorumAlertRole.held);
    expect(await rig.store.latestClaim('a')).toBeNull();

    await rig.run({ location: 'a', minute: 1, status: failed });
    await rig.run({ location: 'b', minute: 2, status: MonitorCheckStatus.notRun });
    expect(await listClaims(rig.store)).toEqual([[1, 'open', 'a']]);
  });

  it('decides failing at minFailingLocations fresh failures and passing below it with a pass', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()));
    await rig.run({ location: 'b', minute: 0, status: failed });
    await rig.run({ location: 'c', minute: 0, status: passed });
    const others = (await rig.store.listSummaries()).flatMap(({ summary }) => summary ?? []);
    const quorum = new QuorumService(() => rig.store, new FakeClock(), new HoldingTimer());
    const rule = { location: 'a', windowMs: 2 * minuteMs, minFailingLocations: 2 };
    const now = new Date(origin + minuteMs);

    expect(quorum.tallyCheck(resultOf(failed), others, now, rule)).toEqual({
      decision: QuorumDecision.failing,
      failingLocations: ['a', 'b'],
      freshLocations: ['a', 'b', 'c'],
    });
    expect(quorum.tallyCheck(resultOf(passed), others, now, rule).decision).toBe(
      QuorumDecision.passing,
    );
  });

  it('lets one of two racing locations create the claim', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()));
    await rig.run({ location: 'c', minute: 0, status: failed });

    // d and e have seen no claim and both decide failing (with c) at once: claim 1 is theirs to race for.
    const outcomes = await Promise.all([
      rig.run({ location: 'd', minute: 0, status: failed }),
      rig.run({ location: 'e', minute: 0, status: failed }),
    ]);

    expect(outcomes.map(roleOf).sort()).toEqual(
      [QuorumAlertRole.deduplicated, QuorumAlertRole.opened].sort(),
    );
    const winner = outcomes.find((outcome) => roleOf(outcome) === QuorumAlertRole.opened);
    expect(await listClaims(rig.store)).toEqual([[1, AlertClaimKind.open, winner?.location ?? '']]);
    expect(outcomes.flatMap((outcome) => outcome?.diagnostics ?? [])).toEqual([]);
  });

  it('alerts alone when the claim write fails', async () => {
    const rig = new LocationsRig(new ClaimRefusingStore(createHistory()));
    await rig.run({ location: 'b', minute: 0, status: failed });

    const outcome = await rig.run({ location: 'a', minute: 0, status: failed });

    expect(outcome?.verdicts[0]).toMatchObject({ role: QuorumAlertRole.alone, claim: null });
    expect(outcome?.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Monitor/QuorumUnavailable', 'warning'],
    ]);
    expect(outcome?.diagnostics[0]?.message).toContain('claim 1 cannot be written');
  });

  it('alerts alone when there is no shared history or the store cannot be built', async () => {
    const quorum = new QuorumService(
      () => {
        throw new Error('no bucket');
      },
      new FakeClock(),
      new HoldingTimer(),
    );
    const input = {
      runId: 'run-a',
      label: 'monitor',
      startedAt: new Date(origin),
      finishedAt: new Date(origin),
      results: [resultOf(failed)],
      notifications: [],
      diagnostics: [],
    };
    const empty: IMonitorState = { schemaVersion: 1, checks: [] };
    const signal = new AbortController().signal;

    const withoutHistory = await quorum.settle(input, scopeOf('a', null, 2, empty), [], signal);
    const unbuilt = await quorum.settle(input, scopeOf('a', 'history', 2, empty), [], signal);

    expect(roleOf(withoutHistory)).toBe(QuorumAlertRole.alone);
    expect(withoutHistory?.diagnostics[0]?.message).toContain('no --history');
    expect(roleOf(unbuilt)).toBe(QuorumAlertRole.alone);
    expect(unbuilt?.diagnostics[0]?.message).toContain('no bucket');
  });

  it('alerts alone, without waiting past the bound, when the store does not answer', async () => {
    const clock = new FakeClock();
    const rig = new LocationsRig(new HangingStore(createHistory()), 2, new FakeTimer(clock));

    const outcome = await rig.run({ location: 'a', minute: 0, status: failed });

    expect(roleOf(outcome)).toBe(QuorumAlertRole.alone);
    expect(outcome?.diagnostics.map(({ code }) => code)).toEqual(['Monitor/QuorumUnavailable']);
    expect(outcome?.diagnostics[0]?.message).toContain('did not answer within 10 s');
  });

  it('resolves only through a resolve claim', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()));
    await rig.run({ location: 'b', minute: 0, status: failed });
    await rig.run({ location: 'a', minute: 0, status: failed });
    await rig.run({ location: 'c', minute: 0, status: passed });

    // b, still failing, first learns of a's open claim; a recovers: one failing location is below the quorum of 2, so
    // a resolves; b, still failing, never does and learns of the resolve.
    const stillFailing = await rig.run({ location: 'b', minute: 1, status: failed });
    const recovering = await rig.run({ location: 'a', minute: 1, status: passed });
    const seenElsewhere = await rig.run({ location: 'b', minute: 2, status: failed });

    expect(roleOf(stillFailing)).toBe(QuorumAlertRole.deduplicated);
    expect(roleOf(recovering)).toBe(QuorumAlertRole.resolved);
    expect(roleOf(seenElsewhere)).toBe(QuorumAlertRole.deduplicated);
    expect(await listClaims(rig.store)).toEqual([
      [1, AlertClaimKind.open, 'a'],
      [2, AlertClaimKind.resolve, 'a'],
    ]);
  });

  it('pages again when a location that missed the resolve fails with another (3 locations, n = 2)', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()));
    for (const location of ['eu', 'us', 'ap']) {
      await rig.run({ location, minute: 0, status: failed });
    }
    await rig.run({ location: 'eu', minute: 1, status: failed });
    // eu passes while us misses its runs and ap still fails: one failing location, so eu resolves.
    await rig.run({ location: 'ap', minute: 4, status: failed });
    const resolve = await rig.run({ location: 'eu', minute: 4, status: passed });
    // us comes back failing: with ap that is the quorum again. us last saw the open claim, so it must look.
    const reopen = await rig.run({ location: 'us', minute: 5, status: failed });
    const ap = await rig.run({ location: 'ap', minute: 5, status: failed });

    expect(roleOf(resolve)).toBe(QuorumAlertRole.resolved);
    expect(roleOf(reopen)).toBe(QuorumAlertRole.opened);
    expect(roleOf(ap)).toBe(QuorumAlertRole.deduplicated);
    expect(await listClaims(rig.store)).toEqual([
      [1, AlertClaimKind.open, 'us'],
      [2, AlertClaimKind.resolve, 'eu'],
      [3, AlertClaimKind.open, 'us'],
    ]);
  });

  it('resolves an incident when the failing locations stop reporting and the passing one never saw the open', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()));
    await rig.run({ location: 'eu', minute: 0, status: failed });
    await rig.run({ location: 'us', minute: 0, status: failed });
    await rig.run({ location: 'us', minute: 1, status: failed });

    // eu and us stop; ap, which never ran during the incident, learns of claim 1 from us's summary.
    const resolve = await rig.run({ location: 'ap', minute: 5, status: passed });
    const again = await rig.run({ location: 'ap', minute: 6, status: passed });

    expect(roleOf(resolve)).toBe(QuorumAlertRole.resolved);
    expect(roleOf(again)).toBe(QuorumAlertRole.held);
    expect(await listClaims(rig.store)).toEqual([
      [1, AlertClaimKind.open, 'us'],
      [2, AlertClaimKind.resolve, 'ap'],
    ]);
  });

  it('keeps the winner on its channels while its claim stands, and only the winner', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()));
    await rig.run({ location: 'a', minute: 0, status: failed });
    const opened = await rig.run({ location: 'b', minute: 0, status: failed });

    const winner = await rig.run({ location: 'b', minute: 1, status: failed });
    const other = await rig.run({ location: 'a', minute: 1, status: failed });
    const otherAgain = await rig.run({ location: 'a', minute: 2, status: failed });

    expect(roleOf(opened)).toBe(QuorumAlertRole.opened);
    expect(roleOf(winner)).toBe(QuorumAlertRole.owned);
    expect(roleOf(other)).toBe(QuorumAlertRole.deduplicated);
    expect(roleOf(otherAgain)).toBe(QuorumAlertRole.held);
  });

  it('notes the claim seen in the next state, and closes incidents another location resolved', () => {
    const quorum = new QuorumService(
      () => new FileRunHistoryStore(createHistory()),
      new FakeClock(),
      new HoldingTimer(),
    );
    const state: IMonitorState = {
      schemaVersion: 1,
      checks: [
        {
          name: 'a',
          lastRunAt: new Date(origin).toISOString(),
          lastStatus: passed,
          consecutiveFailures: 0,
          failingSince: null,
          scheduleIntervalMs: minuteMs,
          openIncidents: ['oncall'],
          lastClaimSeq: 1,
        },
      ],
    };
    const claim = {
      check: 'a',
      seq: 2,
      kind: AlertClaimKind.resolve,
      location: 'b',
      claimedAt: '',
      runId: 'r',
      failingLocations: [],
      freshLocations: [],
    };
    const outcome: IQuorumOutcome = {
      location: 'a',
      verdicts: [{ checkName: 'a', role: QuorumAlertRole.deduplicated, claim, problem: null }],
      diagnostics: [],
    };
    const resolvedHere: IQuorumOutcome = {
      location: 'b',
      verdicts: [{ checkName: 'a', role: QuorumAlertRole.resolved, claim, problem: null }],
      diagnostics: [],
    };

    const next = quorum.applyClaimsToState(state, outcome);
    const held = quorum.holdResolvesOpen({ ...state, checks: [] }, resolvedHere, []);
    const pending = quorum.holdResolvesOpen(next, resolvedHere, [
      {
        checkName: 'a',
        channelName: 'oncall',
        action: PagerDutyEventAction.resolve,
        status: PagerDutyEventStatus.retryable,
      },
    ]);

    expect(next.checks[0]).toMatchObject({ lastClaimSeq: 2 });
    expect(next.checks[0]?.openIncidents).toBeUndefined();
    expect(held.checks).toEqual([]);
    expect(pending.checks[0]?.openIncidents).toEqual(['oncall']);
    expect(quorum.applyClaimsToState(state, null)).toBe(state);
  });

  it('behaves as today with minFailingLocations 1', async () => {
    const rig = new LocationsRig(new FileRunHistoryStore(createHistory()), 1);
    await rig.run({ location: 'b', minute: 0, status: failed });

    expect(await rig.run({ location: 'a', minute: 0, status: failed })).toBeNull();
    expect(await rig.store.latestClaim('a')).toBeNull();
  });
});
