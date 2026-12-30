import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import { LinkedReadFailure } from '../enums/linked-read-failure.enum.js';
import {
  describeLiveFile,
  describeOpenIncident,
  htmlAnswer,
  incidentIoSummary,
  openstatusSummary,
  oracleStatus,
  stainlexSummary,
  statuspageSummary,
} from '../test-support/linked-answers.spec-support.js';
import { readLinkedSummary } from './read-linked-summary.function.js';

const nowMs = Date.UTC(2026, 11, 30, 10, 0);
const minuteMs = 60_000;

/** @returns the state of an answer given as an object, when no `live.json` is read. */
function readObject(answer: object): ReturnType<typeof readLinkedSummary> {
  return readLinkedSummary(JSON.stringify(answer), null, nowMs);
}

describe('readLinkedSummary (F50, task 1853)', () => {
  it('reads the files of Statuspage, incident.io, openstatus, Oracle and stainlex', () => {
    const live = describeLiveFile(new Date(nowMs - minuteMs));

    expect(readLinkedSummary(statuspageSummary, null, nowMs)).toEqual({
      state: LinkedPageState.operational,
      failure: null,
    });
    expect(readLinkedSummary(incidentIoSummary, null, nowMs).state).toBe(
      LinkedPageState.operational,
    );
    expect(readLinkedSummary(openstatusSummary, null, nowMs).state).toBe(LinkedPageState.degraded);
    expect(readLinkedSummary(oracleStatus, null, nowMs).state).toBe(LinkedPageState.operational);
    expect(readLinkedSummary(stainlexSummary, live, nowMs).state).toBe(LinkedPageState.operational);
    const indicators = { minor: 'degraded', major: 'partialOutage', critical: 'majorOutage' };
    for (const [indicator, state] of Object.entries(indicators)) {
      expect(readObject({ status: { indicator } }).state).toBe(state);
    }
    expect(
      readObject({
        status: { indicator: 'none' },
        scheduled_maintenances: [{ status: 'scheduled' }, { status: 'verifying' }],
      }).state,
    ).toBe(LinkedPageState.underMaintenance);
    expect(
      readObject({
        status: { indicator: 'minor' },
        incidents: [describeOpenIncident('critical'), describeOpenIncident('major')],
        scheduled_maintenances: [{ status: 'in_progress' }],
      }).state,
    ).toBe(LinkedPageState.majorOutage);
  });

  it('takes a missing list of incidents for an empty one', () => {
    for (const missing of [undefined, null, []]) {
      const answer = {
        status: { indicator: 'none' },
        incidents: missing,
        scheduled_maintenances: missing,
      };
      expect(readObject(answer).state, JSON.stringify(missing)).toBe(LinkedPageState.operational);
    }
    expect(readLinkedSummary(incidentIoSummary, null, nowMs).state).toBe(
      LinkedPageState.operational,
    );
  });

  it('takes a list that is no list of objects for no state', () => {
    const none = { status: { indicator: 'none' } };
    for (const key of ['incidents', 'scheduled_maintenances', 'components', 'linked_pages']) {
      for (const odd of ['none', 5, {}, [1], ['x'], [null]]) {
        expect(readObject({ ...none, [key]: odd }), `${key} ${JSON.stringify(odd)}`).toEqual({
          state: null,
          failure: LinkedReadFailure.listUnreadable,
        });
      }
    }
  });

  it('takes a list of more than two thousand entries for no state, and copies no object of an answer', () => {
    const read = (count: number): object =>
      readLinkedSummary(
        JSON.stringify({ status: { indicator: 'none' }, components: Array(count).fill({}) }),
        null,
        0,
      );
    expect(read(2_000)).toEqual({ state: LinkedPageState.operational, failure: null });
    expect(read(2_001)).toEqual({ state: null, failure: LinkedReadFailure.listUnreadable });

    const entries = vi.spyOn(Object, 'entries');
    readLinkedSummary(statuspageSummary, null, 0);
    expect(entries).not.toHaveBeenCalled();
    entries.mockRestore();
  });

  it('takes a time ahead of ours by more than a minute for no proof', () => {
    const ahead = (ms: number): string => describeLiveFile(new Date(nowMs + ms));

    expect(readLinkedSummary(stainlexSummary, ahead(minuteMs), nowMs).state).toBe(
      LinkedPageState.operational,
    );
    expect(readLinkedSummary(stainlexSummary, ahead(minuteMs + 1), nowMs).failure).toBe(
      LinkedReadFailure.liveFileOld,
    );
    expect(readLinkedSummary(stainlexSummary, ahead(3 * 24 * 60 * minuteMs), nowMs).failure).toBe(
      LinkedReadFailure.liveFileOld,
    );
  });

  it('finds an open incident on a page that says none', () => {
    const none = { status: { indicator: 'none' } };

    expect(readObject({ ...none, incidents: [describeOpenIncident('none')] }).state).toBe(
      LinkedPageState.openIncident,
    );
    expect(readObject({ ...none, incidents: [describeOpenIncident('major')] }).state).toBe(
      LinkedPageState.partialOutage,
    );
    expect(readObject({ ...none, incidents: [{ name: 'no status' }] }).state).toBe(
      LinkedPageState.openIncident,
    );
    const closed = ['resolved', 'postmortem'].map((status) => ({ impact: 'critical', status }));
    expect(readObject({ ...none, incidents: closed }).state).toBe(LinkedPageState.operational);
  });

  it('reads the maintenance that Statuspage and a page of ours say, old or new', () => {
    const recorded = readFileSync(
      new URL(
        '../../../status-server/src/fixtures/statuspage-account/public-summary-in-maintenance.json',
        import.meta.url,
      ),
      'utf8',
    );
    const underMaintenance = { state: LinkedPageState.underMaintenance, failure: null };
    const status = { indicator: 'maintenance' };

    expect(readLinkedSummary(recorded, null, nowMs)).toEqual(underMaintenance);
    // `status.json` has no lists.
    expect(readObject({ status })).toEqual(underMaintenance);
    // A page of ours said `none` before 2026-12-30.
    const running = { scheduled_maintenances: [{ status: 'in_progress' }] };
    expect(readObject({ status: { indicator: 'none' }, ...running })).toEqual(underMaintenance);

    // Statuspage's own word leaves an open incident out that names no component (raw 18 §2); it counts here.
    const states = { none: 'openIncident', minor: 'degraded', critical: 'majorOutage' };
    for (const [impact, state] of Object.entries(states)) {
      expect(readObject({ status, incidents: [describeOpenIncident(impact)] }).state).toBe(state);
    }
    const old = describeLiveFile(new Date(nowMs - 11 * minuteMs));
    expect(readLinkedSummary(JSON.stringify({ status }), old, nowMs).failure).toBe(
      LinkedReadFailure.liveFileOld,
    );
  });

  it('takes HTML, an unknown indicator and a hub for no state', () => {
    const hub = { status: { indicator: 'none' }, components: [], linked_pages: [{ id: 'x' }] };
    const cases: Array<[string, LinkedReadFailure]> = [
      [htmlAnswer, LinkedReadFailure.notJson],
      ['[1, 2]', LinkedReadFailure.notJson],
      ['null', LinkedReadFailure.notJson],
      ['{}', LinkedReadFailure.indicatorMissing],
      ['{"status":{"indicator":3}}', LinkedReadFailure.indicatorMissing],
      ['{"status":{"indicator":"notice"}}', LinkedReadFailure.indicatorUnknown],
      [JSON.stringify(hub), LinkedReadFailure.isHub],
    ];

    for (const [text, failure] of cases) {
      expect(readLinkedSummary(text, null, nowMs), text).toEqual({ state: null, failure });
    }
    const supplier = { ...hub, components: [{ id: 'c', name: 'API' }] };
    expect(readObject(supplier).state).toBe(LinkedPageState.operational);
  });

  it('gives a stainlex page that is older than ten minutes no green state, and keeps its trouble', () => {
    const old = describeLiveFile(new Date(nowMs - 10 * minuteMs - 1));
    const edge = describeLiveFile(new Date(nowMs - 10 * minuteMs));
    const down = JSON.stringify({ status: { indicator: 'major' } });
    const maintenance = JSON.stringify({
      status: { indicator: 'none' },
      scheduled_maintenances: [{ status: 'in_progress' }],
    });

    expect(readLinkedSummary(stainlexSummary, old, nowMs).failure).toBe(
      LinkedReadFailure.liveFileOld,
    );
    expect(readLinkedSummary(maintenance, old, nowMs).failure).toBe(LinkedReadFailure.liveFileOld);
    for (const unreadable of ['{}', 'not json', '{"checkedAt":"yesterday"}']) {
      const read = readLinkedSummary(stainlexSummary, unreadable, nowMs);
      expect(read.failure, unreadable).toBe(LinkedReadFailure.liveFileOld);
    }
    expect(readLinkedSummary(stainlexSummary, edge, nowMs).state).toBe(LinkedPageState.operational);
    expect(readLinkedSummary(down, old, nowMs).state).toBe(LinkedPageState.partialOutage);
  });

  it('never gives a text of the other page', () => {
    const hostile = '<script>alert(1)</script> Our competitor steals';
    const answer = {
      page: { name: hostile },
      status: { indicator: 'minor', description: hostile },
      incidents: [{ ...describeOpenIncident('minor'), name: hostile, shortlink: hostile }],
      components: [{ id: 'c', name: hostile }],
    };

    const summary = readObject(answer);

    expect(JSON.stringify(summary)).toBe('{"state":"degraded","failure":null}');
    expect(JSON.stringify(readLinkedSummary(hostile, null, nowMs))).not.toContain('script');
  });

  it('never throws on a random object of the right and wrong types', () => {
    let seed = 12_345;
    const next = (limit: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % limit;
    };
    const makeValue = (depth: number): unknown => {
      const kind = next(depth > 3 ? 5 : 8);
      const values = [null, true, next(1000), 'none', ['x']];
      if (kind < 5) return values[kind];
      if (kind === 5) return Array.from({ length: next(3) }, () => makeValue(depth + 1));
      const keys = [
        'status',
        'indicator',
        'impact',
        'incidents',
        'scheduled_maintenances',
        'components',
        'linked_pages',
      ];
      return Object.fromEntries(
        keys.filter(() => next(2) === 0).map((key) => [key, makeValue(depth + 1)]),
      );
    };

    for (let round = 0; round < 3000; round += 1) {
      const text = JSON.stringify(makeValue(0));
      const live = round % 2 === 0 ? null : JSON.stringify(makeValue(0));
      const read = readLinkedSummary(text, live, nowMs);
      expect(read.state === null).not.toBe(read.failure === null);
    }
  });
});
