import { describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { ICheckDayRead } from '../interfaces/i-check-day-read.js';
import type { IDashboardCheck } from '../interfaces/i-dashboard-check.js';
import type { IDashboardModel } from '../interfaces/i-dashboard-model.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { IStatusFeedRead } from '../interfaces/i-status-feed-read.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import type { IAlertClaimStore } from '../ports/alert-claim-store.port.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { DashboardModelService } from './dashboard-model.service.js';
import { HtmlDashboardCheckService } from './html-dashboard-check.service.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';

const written: IMonitorStateWriteOutcome = { isWritten: true, problem: null, isConflict: false };

/** A store that holds only the given summaries and claims, and no failure detail. */
class SummaryOnlyStore implements IRunHistoryStore, IAlertClaimStore {
  constructor(
    private readonly summaries: readonly IRunHistorySummary[],
    private readonly claims: readonly IAlertClaim[] | null = [],
  ) {}

  writeRecord(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve(written);
  }

  replaceRecord(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve(written);
  }

  writeFailureDetail(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve(written);
  }

  readSummary(): Promise<IRunHistorySummaryRead> {
    return Promise.reject(new Error('not read by the dashboard'));
  }

  listSummaries(): Promise<IRunHistorySummaryRead[]> {
    return Promise.resolve(
      this.summaries.map((summary) => ({
        summary,
        problem: null,
        revision: null,
        isAccessFailure: false,
      })),
    );
  }

  writeSummary(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve(written);
  }

  readDay(_location: string, date: string): Promise<ICheckDayRead> {
    return Promise.resolve({
      date,
      day: null,
      problem: null,
      revision: null,
      isAccessFailure: false,
    });
  }

  readDays(): Promise<ICheckDayRead[]> {
    return Promise.resolve([]);
  }

  writeDay(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve(written);
  }

  readFeed(): Promise<IStatusFeedRead> {
    return Promise.resolve({ feed: null, problem: null, isAccessFailure: false });
  }

  writeFeed(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve(written);
  }

  readFailureDetails(): Promise<IRunFailureDetail[]> {
    return Promise.resolve([]);
  }

  prune(): Promise<void> {
    return Promise.resolve();
  }

  latestClaim(): Promise<IAlertClaim | null> {
    return Promise.reject(new Error('not read by the dashboard'));
  }

  readClaims(check: string, kept: number): Promise<IAlertClaim[]> {
    if (this.claims === null) {
      return Promise.reject(new Error('the claims cannot be listed'));
    }
    const newestFirst = this.claims.filter((claim) => claim.check === check).reverse();
    return Promise.resolve(newestFirst.slice(0, kept));
  }

  createClaim(): Promise<ClaimCreateOutcome> {
    return Promise.resolve(ClaimCreateOutcome.unavailable);
  }
}

/** Folds `count` runs of one check at a location, a minute apart from 09:00, each with the given status and time. */
function foldRuns(
  location: string,
  count: number,
  status: MonitorCheckStatus,
  durationMs: number,
): IRunHistorySummary {
  const service = new RunHistorySummaryService();
  let summary: IRunHistorySummary | null = null;
  for (let minute = 0; minute < count; minute += 1) {
    const startedAt = new Date(Date.UTC(2026, 11, 18, 9, minute)).toISOString();
    const record: IRunHistoryRecord = {
      schemaVersion: 1,
      runId: `${location}-${minute}`,
      location,
      label: 'nightly',
      startedAt,
      finishedAt: startedAt,
      isFailing: status === MonitorCheckStatus.failed,
      deliveries: [],
      heartbeat: null,
      diagnosticCodes: [],
      checks: [
        {
          name: 'cards',
          status,
          attempts: 1,
          durationMs,
          recovered: false,
          missedRuns: 0,
          failure: null,
        },
      ],
    };
    summary = service.foldRecordIntoSummary(summary, record, 30);
  }
  if (summary === null) {
    throw new Error('no run folded');
  }
  return summary;
}

/** The model of histories, each held by its own store. */
function readModel(histories: Record<string, IRunHistorySummary[]>): Promise<IDashboardModel> {
  return new DashboardModelService().readModel(Object.keys(histories), (history) => {
    return new SummaryOnlyStore(histories[history] ?? []);
  });
}

/** Claim `seq` of check `cards` by `location`: odd claims open, even ones resolve. */
function claimOf(seq: number, location: string): IAlertClaim {
  return {
    check: 'cards',
    seq,
    kind: seq % 2 === 1 ? AlertClaimKind.open : AlertClaimKind.resolve,
    location,
    claimedAt: `2026-12-18T09:0${seq}:00.000Z`,
    runId: `${location}-${seq}`,
    failingLocations: ['eu-west', 'us-east'],
    freshLocations: ['eu-west', 'us-east'],
  };
}

describe('DashboardModelService claim times (F48 M17, task 1251)', () => {
  it('shows which location sent each change and when, from the claims, and none when they cannot be read', async () => {
    const eu = foldRuns('eu-west', 2, MonitorCheckStatus.passed, 100);
    const claims = [claimOf(1, 'us-east'), claimOf(2, 'eu-west'), claimOf(3, 'eu-west')];
    const service = new DashboardModelService();

    const model = await service.readModel(['h'], () => new SummaryOnlyStore([eu], claims));
    const unreadable = await service.readModel(['h'], () => new SummaryOnlyStore([eu], null));
    const page = new HtmlDashboardCheckService()
      .render(requireCheck(model), model.updatedAt ?? '', false)
      .join('\n');

    expect(model.checks[0]?.claims.map(({ seq, location }) => [seq, location])).toEqual([
      [3, 'eu-west'],
      [2, 'eu-west'],
      [1, 'us-east'],
    ]);
    expect(model.checks[0]?.openClaim).toBe(3);
    expect(page).toContain('<h2>Incidents across locations</h2>');
    expect(page).toContain(
      '<tr><th scope="row">Resolved</th><td>eu-west</td><td>2026-12-18 09:02 UTC</td>',
    );
    expect(page).toContain(
      '<tr><th scope="row">Opened</th><td>us-east</td><td>2026-12-18 09:01 UTC</td>',
    );
    expect(unreadable.checks[0]?.claims).toEqual([]);
    expect(unreadable.checks[0]?.openClaim).toBeNull();
  });
});

/** The model's only check. */
function requireCheck(model: IDashboardModel): IDashboardCheck {
  const [check] = model.checks;
  if (check === undefined) {
    throw new Error('the model has no check');
  }
  return check;
}

describe('DashboardModelService (F48 M17, task 1215)', () => {
  it('keeps the summary updated last when two histories hold the same location', async () => {
    const older = foldRuns('eu-west', 3, MonitorCheckStatus.passed, 100);
    const newer = foldRuns('eu-west', 5, MonitorCheckStatus.failed, 100);

    const model = await readModel({ first: [newer], second: [older] });
    const swapped = await readModel({ first: [older], second: [newer] });

    expect(model.locations).toEqual(['eu-west']);
    expect(model.checks[0]?.locations[0]?.summary?.recent).toHaveLength(5);
    expect(swapped.checks[0]?.locations[0]?.summary?.recent).toHaveLength(5);
    expect(model.checks[0]?.isFailing).toBe(true);
  });

  it('merges three locations in one store into one dashboard row per check', async () => {
    const eu = foldRuns('eu-west', 2, MonitorCheckStatus.passed, 100);
    const us = foldRuns('us-east', 2, MonitorCheckStatus.passed, 100);
    const ap = foldRuns('ap-south', 2, MonitorCheckStatus.failed, 100);

    const model = await readModel({ 's3://shared-history/': [eu, us, ap] });

    expect(model.locations).toEqual(['ap-south', 'eu-west', 'us-east']);
    expect(model.checks).toHaveLength(1);
    expect(model.checks[0]?.locations.map(({ location }) => location)).toEqual([
      'ap-south',
      'eu-west',
      'us-east',
    ]);
    expect(model.checks[0]?.isFailing).toBe(true);
  });

  it('reads the check p95 from every location summed, not from the slowest one', async () => {
    const fast = foldRuns('default', 19, MonitorCheckStatus.passed, 100);
    const slow = foldRuns('eu-west', 1, MonitorCheckStatus.passed, 3000);

    const [check] = (await readModel({ history: [fast, slow] })).checks;

    expect(check?.locations.map(({ p95Ms }) => p95Ms)).toEqual([128, 4096]);
    expect(check?.p95Ms).toBe(128);
  });

  it('marks a streak that fills the kept results as open-ended, and one inside them as not', async () => {
    const longOutage = foldRuns('default', 60, MonitorCheckStatus.failed, 100);
    const shortOutage = foldRuns('eu-west', 30, MonitorCheckStatus.failed, 100);

    const [check] = (await readModel({ history: [longOutage, shortOutage] })).checks;

    expect(
      check?.locations.map(({ streak, isStreakOpenEnded }) => `${streak} ${isStreakOpenEnded}`),
    ).toEqual(['50 true', '30 false']);
  });

  it('takes the check facts from the newest summary that holds it, and has none for an old summary', async () => {
    const withFacts = (summary: IRunHistorySummary, description: string): IRunHistorySummary => ({
      ...summary,
      checks: summary.checks.map((check) => ({
        ...check,
        file: 'monitors/cards.monitor.yml',
        description,
        schedule: 'every 5m',
        alerts: ['oncall'],
      })),
    });
    const older = withFacts(foldRuns('default', 3, MonitorCheckStatus.passed, 100), 'stale');
    const newer = withFacts(foldRuns('eu-west', 5, MonitorCheckStatus.passed, 100), 'fresh');

    const [check] = (await readModel({ history: [older, newer] })).checks;
    const [unfactored] = (
      await readModel({ history: [foldRuns('default', 3, MonitorCheckStatus.passed, 100)] })
    ).checks;

    expect(check?.facts).toEqual({
      file: 'monitors/cards.monitor.yml',
      description: 'fresh',
      schedule: 'every 5m',
      alerts: ['oncall'],
    });
    expect(unfactored?.facts).toEqual({});
  });

  it('leaves out a check whose name is not a check name, as unavailable', async () => {
    const summary = foldRuns('default', 1, MonitorCheckStatus.passed, 100);
    const escaped = summary.checks.map((check) => ({ ...check, name: '../../escaped' }));

    const model = await readModel({
      history: [{ ...summary, checks: [...escaped, ...summary.checks] }],
    });

    expect(model.checks.map(({ name }) => name)).toEqual(['cards']);
    expect(model.unavailable).toEqual([
      {
        history: 'history',
        problem:
          'the summary of default holds a check named "../../escaped", which is not a check name, so it is left out',
      },
    ]);
  });
});
