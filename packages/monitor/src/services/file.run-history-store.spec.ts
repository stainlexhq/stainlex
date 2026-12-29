import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import { FileRunHistoryStore } from './file.run-history-store.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function historyDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'monitor-history-store-'));
  directories.push(directory);
  return directory;
}

function record(startedAt: string, runId: string): IRunHistoryRecord {
  return {
    schemaVersion: 1,
    runId,
    location: 'eu-west',
    label: 'nightly',
    startedAt,
    finishedAt: startedAt,
    isFailing: false,
    deliveries: [],
    heartbeat: null,
    diagnosticCodes: [],
    checks: [],
  };
}

const check: IMonitorCheckResult = {
  name: 'cards',
  file: 'monitors/cards.monitor.yml',
  status: MonitorCheckStatus.failed,
  attempts: 1,
  maxAttempts: 1,
  durationMs: 10,
  steps: [],
  recovered: false,
  missedRuns: 0,
  overlapSkipped: 0,
};

function detail(startedAt: string, runId: string): IRunFailureDetail {
  return { runId, location: 'eu-west', startedAt, check };
}

const summary: IRunHistorySummary = {
  schemaVersion: 1,
  location: 'eu-west',
  updatedAt: '2026-12-18T10:00:01.000Z',
  checks: [],
};

describe('FileRunHistoryStore (F48 M17, task 1210)', () => {
  it('writes a record under the location and day, create-only and never rewritten', async () => {
    const directory = historyDirectory();
    const store = new FileRunHistoryStore(directory);
    const first = record('2026-12-18T10:00:00.000Z', 'r1');
    expect(await store.writeRecord(first)).toEqual({
      isWritten: true,
      problem: null,
      isConflict: false,
    });
    const again = await store.writeRecord({ ...first, label: 'rewritten' });
    expect(again.isWritten).toBe(false);
    expect(again.isConflict).toBe(true);
    const path = join(
      directory,
      'history',
      'runs',
      'eu-west',
      '2026-12-18',
      '2026-12-18T10-00-00.000Z-r1.json',
    );
    const text = readFileSync(path, 'utf8');
    expect(text).toContain('"label": "nightly"');
    expect(text.endsWith('}\n')).toBe(true);
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });

  it('reads a missing summary as null with no problem, and round-trips one by tmp and rename', async () => {
    const directory = historyDirectory();
    const store = new FileRunHistoryStore(directory);
    expect(await store.readSummary('eu-west')).toEqual({
      summary: null,
      problem: null,
      revision: null,
      isAccessFailure: false,
    });
    expect((await store.writeSummary(summary, null)).isWritten).toBe(true);
    expect((await store.readSummary('eu-west')).summary).toEqual(summary);
    expect(readdirSync(join(directory, 'history', 'summary'))).toEqual(['eu-west.json']);
    expect((await store.listSummaries()).map((read) => read.summary?.location)).toEqual([
      'eu-west',
    ]);
  });

  it('reads an invalid summary as unreadable content, not an access failure', async () => {
    const directory = historyDirectory();
    const store = new FileRunHistoryStore(directory);
    await store.writeSummary(summary, null);
    writeFileSync(join(directory, 'history', 'summary', 'eu-west.json'), '{"schemaVersion":');
    expect(await store.readSummary('eu-west')).toEqual({
      summary: null,
      problem: 'it is not valid JSON',
      revision: null,
      isAccessFailure: false,
    });
  });

  it('reads the newest failure details first and prunes old days and details', async () => {
    const directory = historyDirectory();
    const store = new FileRunHistoryStore(directory);
    const days = ['2026-12-16', '2026-12-17', '2026-12-18'];
    await Promise.all(
      days.flatMap((day, index) => [
        store.writeRecord(record(`${day}T10:00:00.000Z`, `r${index}`)),
        store.writeFailureDetail(detail(`${day}T10:00:00.000Z`, `r${index}`)),
      ]),
    );
    expect(
      (await store.readFailureDetails('eu-west', 'cards', 2)).map((kept) => kept.runId),
    ).toEqual(['r2', 'r1']);
    await store.prune('eu-west', '2026-12-17', 1, '2025-11-13');
    expect(readdirSync(join(directory, 'history', 'runs', 'eu-west'))).toEqual([
      '2026-12-17',
      '2026-12-18',
    ]);
    expect(
      (await store.readFailureDetails('eu-west', 'cards', 5)).map((kept) => kept.runId),
    ).toEqual(['r2']);
  });
});
