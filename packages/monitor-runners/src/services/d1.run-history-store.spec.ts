import { toRunHistoryText } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { D1RunHistoryStore } from './d1.run-history-store.js';
import { InMemoryD1HistoryDatabase } from './in-memory-d1-history.spec-support.js';
import {
  buildCheckSummary,
  buildDetail,
  buildRecord,
  buildSummary,
  specLocation,
} from './run-history.spec-support.js';

/** D1's limit for a string or a row, in bytes (facts G4). */
const d1RowLimitBytes = 2_000_000;
/** D1's limit for a statement, in bytes (facts G4). */
const d1StatementLimitBytes = 100_000;

function build(): { database: InMemoryD1HistoryDatabase; store: D1RunHistoryStore } {
  const database = new InMemoryD1HistoryDatabase();
  return { database, store: new D1RunHistoryStore(database) };
}

describe('D1RunHistoryStore (F48 M17, task 1212)', () => {
  it('writes 3 rows a run at most when no check failed', async () => {
    const { database, store } = build();
    const first = await store.writeRecord(buildRecord('2026-12-18T10:00:00.000Z', 'r1'));
    const read = await store.readSummary(specLocation);
    const second = await store.writeSummary(buildSummary(['cards']), read.revision);

    expect(first.isWritten && second.isWritten).toBe(true);
    expect(database.rowsWritten).toBe(3);

    const third = await store.writeRecord(buildRecord('2026-12-18T10:01:00.000Z', 'r2'));
    const next = await store.readSummary(specLocation);
    await store.writeSummary(buildSummary(['cards']), next.revision);
    expect(third.isWritten).toBe(true);
    expect(database.rowsWritten).toBe(6);
  });

  it('creates a record and a failure detail once, as the stored text', async () => {
    const { database, store } = build();
    const record = buildRecord('2026-12-18T10:00:00.000Z', 'r1');
    const detail = buildDetail('cards', '2026-12-18T10:00:00.000Z', 'r1');

    expect((await store.writeRecord(record)).isWritten).toBe(true);
    expect((await store.writeFailureDetail(detail)).isWritten).toBe(true);
    const again = await store.writeRecord({ ...record, label: 'rewritten' });
    const detailAgain = await store.writeFailureDetail(detail);

    expect(again).toEqual({
      isWritten: false,
      problem: 'the row already exists',
      isConflict: true,
    });
    expect(detailAgain.isConflict).toBe(true);
    expect(database.runs[0]?.document).toBe(toRunHistoryText(record));
    expect(database.failures[0]?.document).toBe(toRunHistoryText(detail));
  });

  it('reads a missing summary as null with no problem, then the summary written, checks sorted', async () => {
    const { store } = build();
    expect(await store.readSummary(specLocation)).toEqual({
      summary: null,
      problem: null,
      revision: null,
      isAccessFailure: false,
    });

    const summary = buildSummary(['zeta', 'cards']);
    expect((await store.writeSummary(summary, null)).isWritten).toBe(true);
    const read = await store.readSummary(specLocation);

    expect(read.summary).toEqual(summary);
    expect(read.revision).toBe('1');
    expect(read.summary?.checks.map((check) => check.name)).toEqual(['cards', 'zeta']);
  });

  it('refuses a stale summary version and keeps the newer one', async () => {
    const { database, store } = build();
    await store.writeSummary(buildSummary(['cards']), null);
    const read = await store.readSummary(specLocation);
    const newer = { ...buildSummary(['cards']), updatedAt: '2026-12-18T10:05:00.000Z' };
    expect((await store.writeSummary(newer, read.revision)).isWritten).toBe(true);
    const rowsBefore = database.rowsWritten;

    const stale = await store.writeSummary(
      { ...buildSummary(['cards']), updatedAt: '2026-12-18T10:06:00.000Z' },
      read.revision,
    );
    const duplicateCreate = await store.writeSummary(
      { ...buildSummary(['cards']), updatedAt: '2026-12-18T10:07:00.000Z' },
      null,
    );

    expect(stale).toEqual({
      isWritten: false,
      problem: 'the summary changed since it was read',
      isConflict: true,
    });
    expect(duplicateCreate.isConflict).toBe(true);
    expect(database.rowsWritten).toBe(rowsBefore);
    expect((await store.readSummary(specLocation)).summary?.updatedAt).toBe(newer.updatedAt);
    expect((await store.readSummary(specLocation)).revision).toBe('2');
  });

  it('keeps each row under D1 limits at 100 checks, 30 days in the worst case', async () => {
    const { database, store } = build();
    const names = Array.from({ length: 100 }, (_unused, index) => `check-${String(index)}`);
    const summary = buildSummary(names, 30);

    await store.writeSummary(summary, null);

    const wholeBytes = Buffer.byteLength(toRunHistoryText(summary));
    const widest = Math.max(
      ...database.summaryChecks.map((row) => Buffer.byteLength(String(row.document))),
    );
    expect(wholeBytes).toBeGreaterThan(d1RowLimitBytes - 100_000);
    expect(widest).toBeLessThan(d1StatementLimitBytes);
    expect(Buffer.byteLength(String(database.summaries[0]?.document))).toBeLessThan(1000);
    expect(database.batchCalls).toBe(1);
    expect((await store.readSummary(specLocation)).summary).toEqual(summary);
  });

  it('keeps one check row under the statement limit at the 400 days the most keepDays allows', () => {
    const row = JSON.stringify(buildCheckSummary('c'.repeat(63), 400));
    expect(Buffer.byteLength(row)).toBeLessThan(d1StatementLimitBytes);
  });

  it('reads an unparseable check row as an invalid summary with its revision', async () => {
    const { database, store } = build();
    await store.writeSummary(buildSummary(['cards']), null);
    const [row] = database.summaryChecks;
    if (row !== undefined) {
      row.document = 'secret-body-text';
    }

    const read = await store.readSummary(specLocation);

    expect(read.summary).toBeNull();
    expect(read.problem).toBe('it is not valid JSON');
    expect(read.problem).not.toContain('secret-body-text');
    expect(read.isAccessFailure).toBe(false);
    expect(read.revision).toBe('1');
  });

  it('lists every location summary sorted', async () => {
    const { store } = build();
    await store.writeSummary({ ...buildSummary(['cards']), location: 'us-east' }, null);
    await store.writeSummary(buildSummary(['cards']), null);

    const summaries = await store.listSummaries();

    expect(summaries.map((read) => read.summary?.location)).toEqual(['eu-west', 'us-east']);
  });

  it('answers a problem or an access failure when D1 is down, never a rejection', async () => {
    const { database, store } = build();
    database.isFailing = true;

    const outcome = await store.writeRecord(buildRecord('2026-12-18T10:00:00.000Z', 'r1'));
    const summaryOutcome = await store.writeSummary(buildSummary(['cards']), null);
    const read = await store.readSummary(specLocation);

    expect(outcome).toEqual({
      isWritten: false,
      problem: 'D1_ERROR: unavailable',
      isConflict: false,
    });
    expect(summaryOutcome.isWritten).toBe(false);
    expect(read.isAccessFailure).toBe(true);
    expect(await store.listSummaries()).toEqual([]);
    expect(await store.readFailureDetails(specLocation, 'cards', 3)).toEqual([]);
  });

  it('reads the newest failure details first and prunes beyond the newest and before the day', async () => {
    const { database, store } = build();
    await store.writeRecord(buildRecord('2026-11-01T10:00:00.000Z', 'old'));
    await store.writeRecord(buildRecord('2026-12-18T10:00:00.000Z', 'new'));
    for (const minute of ['00', '01', '02']) {
      await store.writeFailureDetail(
        buildDetail('cards', `2026-12-18T10:${minute}:00.000Z`, `r${minute}`),
      );
    }
    const newest = await store.readFailureDetails(specLocation, 'cards', 2);
    expect(newest.map((detail) => detail.runId)).toEqual(['r02', 'r01']);

    await store.prune(specLocation, '2026-12-01', 1);

    expect(database.runs.map((row) => row.runId)).toEqual(['new']);
    expect(database.failures.map((row) => row.runId)).toEqual(['r02']);
  });
});
