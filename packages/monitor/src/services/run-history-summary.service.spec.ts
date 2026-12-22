import { describe, expect, it } from 'vitest';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';

/** A delivery of a run to one channel, naming the given checks. */
function delivery(channel: string, checks: string[]): IDeliveryResult {
  return {
    channel,
    kind: AlertChannelKind.slack,
    event: AlertEventKind.failed,
    checks,
    status: DeliveryStatus.sent,
    attempts: 1,
    httpStatus: 200,
    reason: null,
    claimedBy: null,
  };
}

/** A run record at minute `minute` of 2026-12-18 with two checks and the given deliveries. */
function record(minute: number, deliveries: IDeliveryResult[]): IRunHistoryRecord {
  const startedAt = new Date(Date.UTC(2026, 11, 18, 9, minute)).toISOString();
  const check = {
    status: MonitorCheckStatus.failed,
    attempts: 1,
    durationMs: 100,
    recovered: false,
    missedRuns: 0,
    failure: null,
  };
  return {
    schemaVersion: 1,
    runId: `run${String(minute).padStart(2, '0')}`,
    location: 'eu-west',
    label: 'nightly',
    startedAt,
    finishedAt: startedAt,
    isFailing: true,
    deliveries,
    heartbeat: null,
    diagnosticCodes: [],
    checks: [
      { ...check, name: 'accounts' },
      { ...check, name: 'cards' },
    ],
  };
}

describe('RunHistorySummaryService deliveries (F48 M17, ruling R29)', () => {
  it('keeps the newest 10 deliveries that name each check, newest first', () => {
    const service = new RunHistorySummaryService();
    let summary: IRunHistorySummary | null = null;
    for (let minute = 0; minute < 12; minute += 1) {
      summary = service.foldRecordIntoSummary(
        summary,
        record(minute, [
          delivery('team-slack', ['cards']),
          delivery('oncall', ['accounts', 'cards']),
        ]),
        30,
      );
    }
    const cards = summary?.checks.find(({ name }) => name === 'cards');
    const accounts = summary?.checks.find(({ name }) => name === 'accounts');

    expect(cards?.deliveries?.map(({ runId, channel }) => `${runId} ${channel}`)).toEqual([
      'run11 team-slack',
      'run11 oncall',
      'run10 team-slack',
      'run10 oncall',
      'run09 team-slack',
      'run09 oncall',
      'run08 team-slack',
      'run08 oncall',
      'run07 team-slack',
      'run07 oncall',
    ]);
    expect(accounts?.deliveries?.map(({ runId }) => runId)).toEqual([
      'run11',
      'run10',
      'run09',
      'run08',
      'run07',
      'run06',
      'run05',
      'run04',
      'run03',
      'run02',
    ]);
    expect(cards?.deliveries?.[0]).toEqual({
      channel: 'team-slack',
      kind: AlertChannelKind.slack,
      event: AlertEventKind.failed,
      status: DeliveryStatus.sent,
      attempts: 1,
      httpStatus: 200,
      reason: null,
      claimedBy: null,
      startedAt: '2026-12-18T09:11:00.000Z',
      runId: 'run11',
    });
  });

  it('adds no deliveries field to a check no delivery has named, and keeps an old summary as it was', () => {
    const service = new RunHistorySummaryService();
    const first = service.foldRecordIntoSummary(null, record(0, []), 30);
    expect(first.checks.every((check) => !('deliveries' in check))).toBe(true);

    const second = service.foldRecordIntoSummary(
      first,
      record(1, [delivery('team-slack', ['cards'])]),
      30,
    );
    expect(second.checks.find(({ name }) => name === 'accounts')).not.toHaveProperty('deliveries');
    expect(second.checks.find(({ name }) => name === 'cards')?.deliveries).toHaveLength(1);
  });
});

describe('RunHistorySummaryService check facts (F48 M17, ruling R35)', () => {
  const facts = {
    file: 'monitors/cards.monitor.yml',
    description: 'Cards API',
    schedule: 'every 5m',
    alerts: ['oncall'],
  };

  it('keeps the facts of the newest run, and drops one the newest run no longer records', () => {
    const service = new RunHistorySummaryService();
    const first = record(0, []);
    const second = record(1, []);
    const third = record(2, []);
    first.checks = first.checks.map((check) => ({ ...check, ...facts }));
    second.checks = second.checks.map((check) => ({
      ...check,
      ...facts,
      description: 'Cards API v2',
      schedule: 'cron */10 * * * *',
      alerts: [],
    }));
    const afterFirst = service.foldRecordIntoSummary(null, first, 30);
    const afterSecond = service.foldRecordIntoSummary(afterFirst, second, 30);
    const cards = afterSecond.checks.find(({ name }) => name === 'cards');
    expect(cards).toMatchObject({
      file: facts.file,
      description: 'Cards API v2',
      schedule: 'cron */10 * * * *',
      alerts: [],
    });
    const afterThird = service.foldRecordIntoSummary(afterSecond, third, 30);
    const bare = afterThird.checks.find(({ name }) => name === 'cards');
    expect(bare).not.toHaveProperty('description');
    expect(bare).not.toHaveProperty('alerts');
  });
});
