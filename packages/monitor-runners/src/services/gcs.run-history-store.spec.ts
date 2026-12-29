import { toRunHistoryText } from '@stainlex/monitor';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeGcsServer } from './fake-gcs-server.spec-support.js';
import { GcsRunHistoryStore } from './gcs.run-history-store.js';
import { createGcsClient, FailingTokenProvider } from './gcs.spec-support.js';
import {
  buildDetail,
  buildRecord,
  buildSummary,
  specLocation,
} from './run-history.spec-support.js';

const bucket = 'history-bucket';
const summaryName = 'monitor/history/summary/eu-west.json';

describe('GcsRunHistoryStore (F48 M17, task 1212)', () => {
  let server: FakeGcsServer;
  let origin: string;
  let store: GcsRunHistoryStore;

  beforeEach(async () => {
    server = new FakeGcsServer();
    origin = await server.start();
    store = new GcsRunHistoryStore(createGcsClient(origin), `gs://${bucket}/monitor`);
  });

  afterEach(async () => {
    await server.stop();
  });

  it('writes records under the location and day prefix with ifGenerationMatch=0, create-only', async () => {
    const first = buildRecord('2026-12-18T10:00:00.000Z', 'r1');
    const name = 'monitor/history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-r1.json';

    expect(await store.writeRecord(first)).toEqual({
      isWritten: true,
      problem: null,
      isConflict: false,
    });
    const upload = server.requests.find((request) => request.method === 'POST');
    expect(upload?.query.get('ifGenerationMatch')).toBe('0');
    expect(server.textOf(bucket, name)).toBe(toRunHistoryText(first));

    const again = await store.writeRecord({ ...first, label: 'rewritten' });
    expect(again.isWritten).toBe(false);
    expect(again.isConflict).toBe(true);
    expect(server.textOf(bucket, name)).toContain('nightly');
  });

  it('writes a failure detail under the check and refuses to rewrite it', async () => {
    const detail = buildDetail('cards', '2026-12-18T10:00:00.000Z', 'r1');

    expect((await store.writeFailureDetail(detail)).isWritten).toBe(true);
    expect((await store.writeFailureDetail(detail)).isConflict).toBe(true);
    expect(server.namesUnder(bucket, 'monitor/history/failures/')).toEqual([
      'monitor/history/failures/eu-west/cards/2026-12-18T10-00-00.000Z-r1.json',
    ]);
  });

  it('reads a missing summary as null with no problem', async () => {
    expect(await store.readSummary(specLocation)).toEqual({
      summary: null,
      problem: null,
      revision: null,
      isAccessFailure: false,
    });
  });

  it('creates the summary only if absent, then replaces it at the generation read', async () => {
    const summary = buildSummary(['cards']);
    expect((await store.writeSummary(summary, null)).isWritten).toBe(true);
    expect(server.textOf(bucket, summaryName)).toBe(toRunHistoryText(summary));

    const read = await store.readSummary(specLocation);
    expect(read.summary).toEqual(summary);
    expect(read.revision).toMatch(/^\d+$/);
    const next = { ...summary, updatedAt: '2026-12-18T10:01:01.000Z' };
    expect((await store.writeSummary(next, read.revision)).isWritten).toBe(true);
    const sent = server.requests.filter((request) => request.method === 'POST').at(-1);
    expect(sent?.query.get('ifGenerationMatch')).toBe(read.revision);
  });

  it('refuses a stale summary version and keeps the newer one', async () => {
    await store.writeSummary(buildSummary(['cards']), null);
    const read = await store.readSummary(specLocation);
    const newer = { ...buildSummary(['newer']), updatedAt: '2026-12-18T10:05:00.000Z' };
    server.seed(bucket, summaryName, toRunHistoryText(newer));

    const outcome = await store.writeSummary(buildSummary(['mine']), read.revision);

    expect(outcome.isWritten).toBe(false);
    expect(outcome.isConflict).toBe(true);
    expect(server.textOf(bucket, summaryName)).toContain('newer');
    const second = await store.writeSummary(buildSummary(['again']), null);
    expect(second.isConflict).toBe(true);
  });

  it('reads an invalid summary with its generation, never its text, so the next write heals it', async () => {
    const generation = server.seed(bucket, summaryName, 'secret-body-text');

    const read = await store.readSummary(specLocation);

    expect(read.summary).toBeNull();
    expect(read.problem).toBe('it is not valid JSON');
    expect(read.isAccessFailure).toBe(false);
    expect(read.revision).toBe(generation);
    expect((await store.writeSummary(buildSummary(['cards']), generation)).isWritten).toBe(true);
  });

  it('answers a failed token as an access failure and a problem, never a rejection', async () => {
    const failing = new GcsRunHistoryStore(
      createGcsClient(origin, new FailingTokenProvider()),
      `gs://${bucket}/monitor`,
    );

    const read = await failing.readSummary(specLocation);
    const outcome = await failing.writeRecord(buildRecord('2026-12-18T10:00:00.000Z', 'r1'));

    expect(read.isAccessFailure).toBe(true);
    expect(outcome).toEqual({
      isWritten: false,
      problem: expect.stringContaining('metadata server') as string,
      isConflict: false,
    });
    const listed = await failing.listSummaries();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.isAccessFailure).toBe(true);
    expect(listed[0]?.summary).toBeNull();
    expect(await failing.readFailureDetails(specLocation, 'cards', 5)).toEqual([]);
  });

  it('answers a problem for a history path that is not a gs:// bucket path', async () => {
    const misplaced = new GcsRunHistoryStore(createGcsClient(origin), './history');

    const outcome = await misplaced.writeSummary(buildSummary(['cards']), null);

    expect(outcome.isWritten).toBe(false);
    expect(outcome.problem).toContain('gs://');
    expect((await misplaced.readSummary(specLocation)).isAccessFailure).toBe(true);
  });

  it('lists every location summary sorted and reads the newest failure details first', async () => {
    await store.writeSummary({ ...buildSummary(['cards']), location: 'us-east' }, null);
    await store.writeSummary(buildSummary(['cards']), null);
    for (const [index, startedAt] of [
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:01:00.000Z',
      '2026-12-18T10:02:00.000Z',
    ].entries()) {
      await store.writeFailureDetail(buildDetail('cards', startedAt, `r${String(index)}`));
    }

    const summaries = await store.listSummaries();
    const details = await store.readFailureDetails(specLocation, 'cards', 2);

    expect(summaries.map((read) => read.summary?.location)).toEqual(['eu-west', 'us-east']);
    expect(details.map((detail) => detail.runId)).toEqual(['r2', 'r1']);
  });

  it('prunes the days before the given one and the failure details beyond the newest', async () => {
    await store.writeRecord(buildRecord('2026-11-01T10:00:00.000Z', 'old'));
    await store.writeRecord(buildRecord('2026-12-18T10:00:00.000Z', 'new'));
    for (const minute of ['00', '01', '02']) {
      await store.writeFailureDetail(
        buildDetail('cards', `2026-12-18T10:${minute}:00.000Z`, `r${minute}`),
      );
    }
    await store.writeSummary(buildSummary(['cards']), null);

    await store.prune(specLocation, '2026-12-01', 1, '2025-11-14');

    expect(server.namesUnder(bucket, 'monitor/history/runs/')).toHaveLength(1);
    expect(server.namesUnder(bucket, 'monitor/history/failures/')).toEqual([
      'monitor/history/failures/eu-west/cards/2026-12-18T10-02-00.000Z-r02.json',
    ]);
    expect(server.textOf(bucket, summaryName)).toBeDefined();
  });
});
