import { toRunHistoryText } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import {
  d1HistoryStatements,
  d1SummaryChunkMaxBytes,
} from '../constants/d1-statements.constant.js';
import type { ID1Statement } from '../interfaces/i-d1-statement.js';
import { splitSummaryText } from './d1-summary-chunk.function.js';
import { D1RunHistoryStore } from './d1.run-history-store.js';
import { InMemoryD1HistoryDatabase } from './in-memory-d1-history.spec-support.js';
import {
  buildCheckSummary,
  buildRealisticCheckSummary,
  buildDetail,
  buildRecord,
  buildSummary,
  specLocation,
} from './run-history.spec-support.js';

function build(): { database: InMemoryD1HistoryDatabase; store: D1RunHistoryStore } {
  const database = new InMemoryD1HistoryDatabase();
  return { database, store: new D1RunHistoryStore(database) };
}

describe('D1RunHistoryStore (F48 M17, task 1212)', () => {
  it('writes 4 rows a run when a small summary fits one chunk and nothing failed', async () => {
    const { database, store } = build();
    await store.writeRecord(buildRecord('2026-12-18T10:00:00.000Z', 'r1'));
    await store.writeSummary(buildSummary(['cards']), null);
    const rowsAfterFirst = database.rowsWritten;
    expect(rowsAfterFirst).toBe(3);

    const next = await store.readSummary(specLocation);
    await store.writeRecord(buildRecord('2026-12-18T10:01:00.000Z', 'r2'));
    await store.writeSummary(buildSummary(['cards']), next.revision);

    // 1 run + 1 chunk + 1 header + the old version's 1 chunk deleted.
    expect(database.rowsWritten - rowsAfterFirst).toBe(4);
  });

  it('writes the rows of a realistic 100-check summary in chunks of at most 90 KB a run', async () => {
    const { database, store } = build();
    const names = Array.from({ length: 100 }, (_unused, index) => `check-${String(index)}`);
    const summary = {
      ...buildSummary([]),
      checks: names.map((name) => buildRealisticCheckSummary(name, 30)),
    };
    await store.writeSummary(summary, null);
    const read = await store.readSummary(specLocation);
    const rowsBefore = database.rowsWritten;

    await store.writeRecord(buildRecord('2026-12-18T10:00:00.000Z', 'r1'));
    await store.writeSummary(summary, read.revision);

    const textBytes = Buffer.byteLength(JSON.stringify(summary));
    const chunkCount = Math.ceil(textBytes / d1SummaryChunkMaxBytes);
    const sizes = database.summaryChunks.map((chunk) => Buffer.byteLength(chunk.document));
    expect(Math.max(...sizes)).toBeLessThanOrEqual(d1SummaryChunkMaxBytes);
    expect(database.summaryChunks).toHaveLength(chunkCount);
    // 1 run row, the new chunks, the header, and the old version's chunks deleted.
    expect(database.rowsWritten - rowsBefore).toBe(2 + 2 * chunkCount);
    expect(chunkCount).toBeLessThan(15);
    expect((await store.readSummary(specLocation)).summary).toEqual(summary);
  });

  it('keeps every chunk of the worst case, 100 checks of 400 saturated days, under the statement limit', async () => {
    const { database, store } = build();
    const checks = Array.from({ length: 100 }, (_unused, index) =>
      buildCheckSummary(`check-${String(index)}`, 400),
    );

    await store.writeSummary({ ...buildSummary([]), checks }, null);

    const sizes = database.summaryChunks.map((chunk) => Buffer.byteLength(chunk.document));
    expect(Math.max(...sizes)).toBeLessThanOrEqual(d1SummaryChunkMaxBytes);
    expect(sizes.reduce((total, size) => total + size, 0)).toBeGreaterThan(6_000_000);
    expect((await store.readSummary(specLocation)).summary?.checks).toHaveLength(100);
  });

  it('splits at the byte limit without cutting a character and joins back exactly', () => {
    const text = `${'é'.repeat(d1SummaryChunkMaxBytes)}${'😀'.repeat(30_000)}`;

    const chunks = splitSummaryText(text);

    expect(chunks.join('')).toBe(text);
    expect(chunks.every((chunk) => Buffer.byteLength(chunk) <= d1SummaryChunkMaxBytes)).toBe(true);
    expect(chunks.length).toBeGreaterThan(3);
  });

  it('leaves the old version whole when the header commit fails, and heals on the next write', async () => {
    const { database, store } = build();
    const old = buildSummary(['cards']);
    await store.writeSummary(old, null);
    const read = await store.readSummary(specLocation);
    database.failingSql = d1HistoryStatements.updateSummaryHeader;

    const torn = await store.writeSummary(
      { ...buildSummary(['newer']), updatedAt: 'x' },
      read.revision,
    );

    expect(torn.isWritten).toBe(false);
    expect(database.summaryChunks.some((chunk) => chunk.version === 2)).toBe(true);
    const after = await store.readSummary(specLocation);
    expect(after.summary).toEqual(old);
    expect(after.revision).toBe(read.revision);

    database.failingSql = null;
    const healed = await store.writeSummary(buildSummary(['cards']), read.revision);
    expect(healed.isWritten).toBe(true);
    expect(database.summaryChunks.map((chunk) => chunk.version)).toEqual([2]);
  });

  it('keeps the chunks of an uncommitted higher version through a prune', async () => {
    const { database, store } = build();
    const old = buildSummary(['cards']);
    await store.writeSummary(old, null);
    const read = await store.readSummary(specLocation);
    database.failingSql = d1HistoryStatements.updateSummaryHeader;
    await store.writeSummary({ ...buildSummary(['newer']), updatedAt: 'x' }, read.revision);
    database.failingSql = null;

    await store.prune(specLocation, '2026-12-01', 100, '2025-11-14');

    expect(database.summaryChunks.map((chunk) => chunk.version)).toEqual([1, 2]);
    expect((await store.readSummary(specLocation)).summary).toEqual(old);
  });

  it('reads a summary whose chunks are missing as an access failure, not content to replace', async () => {
    const { database, store } = build();
    await store.writeSummary(buildSummary(['cards']), null);
    database.summaryChunks.length = 0;

    const read = await store.readSummary(specLocation);

    expect(read.summary).toBeNull();
    expect(read.isAccessFailure).toBe(true);
    expect(read.revision).toBe('1');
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

  it('reads an unparseable chunk as an invalid summary with its revision', async () => {
    const { database, store } = build();
    await store.writeSummary(buildSummary(['cards']), null);
    const [chunk] = database.summaryChunks;
    if (chunk !== undefined) {
      chunk.document = 'secret-body-text';
    }

    const read = await store.readSummary(specLocation);

    expect(read.summary).toBeNull();
    expect(read.problem).toBe('it is not valid JSON');
    expect(read.problem).not.toContain('secret-body-text');
    expect(read.isAccessFailure).toBe(false);
    expect(read.revision).toBe('1');
  });

  it('writes 4 rows more for each partial write of a run, whose record keeps its row (F50 task 1705)', async () => {
    const { database, store } = build();
    const record = buildRecord('2026-12-18T10:00:00.000Z', 'r1');
    await store.writeRecord(record);
    const first = await store.writeSummary(buildSummary(['cards']), null);
    const rowsBefore = database.rowsWritten;
    await store.replaceRecord({ ...record, label: 'again' });
    await store.writeSummary(buildSummary(['cards']), first.revision ?? null);

    // 1 run + 1 chunk + 1 header + the old version's 1 chunk deleted.
    expect(database.rowsWritten - rowsBefore).toBe(4);
    expect(database.runs).toHaveLength(1);
    expect(database.runs[0]?.document).toContain('again');
  });

  it('reads a summary again when its location committed between the two reads of the list (F50 task 1705)', async () => {
    const { database, store } = build();
    await store.writeSummary(buildSummary(['cards']), null);
    const prepare = database.prepare.bind(database);
    let hasCommitted = false;
    database.prepare = (sql): ID1Statement => {
      if (sql === d1HistoryStatements.listSummaryChunks && !hasCommitted) {
        hasCommitted = true;
        // The header was read at version 1; by the time the chunks are read, version 2 has replaced its two.
        const [header] = database.summaries;
        const [chunk] = database.summaryChunks;
        if (header !== undefined && chunk !== undefined) {
          const half = Math.floor(chunk.document.length / 2);
          Object.assign(header, { version: 2, chunkCount: 2 });
          database.summaryChunks.splice(
            0,
            1,
            { ...chunk, version: 2, document: chunk.document.slice(0, half) },
            { ...chunk, version: 2, chunkIndex: 1, document: chunk.document.slice(half) },
          );
        }
      }
      return prepare(sql);
    };

    const [read] = await store.listSummaries();

    expect(hasCommitted).toBe(true);
    expect(read?.problem).toBeNull();
    expect(read?.revision).toBe('2');
    expect(read?.summary?.checks.map(({ name }) => name)).toEqual(['cards']);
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
    const listed = await store.listSummaries();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.isAccessFailure).toBe(true);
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

    await store.prune(specLocation, '2026-12-01', 1, '2025-11-14');

    expect(database.runs.map((row) => row.runId)).toEqual(['new']);
    expect(database.failures.map((row) => row.runId)).toEqual(['r02']);
  });
});
