import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import { LinkedReadFailure } from '../enums/linked-read-failure.enum.js';
import type { IApiV2Content } from '../interfaces/i-api-v2-content.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createEmergencyMerge } from '../status-emergency.module.js';
import { readApiV2Files, readApiV2Texts } from '../test-support/api-v2-files.spec-support.js';
import { createGoodDayModel } from '../test-support/front-page-models.spec-support.js';
import { createLinkedPage } from '../test-support/site-model-parts.spec-support.js';
import { SettableClock } from '../test-support/status-store-fixture.spec-support.js';
import { readLinkedSummary } from './read-linked-summary.function.js';

const { degraded, majorOutage, openIncident, operational, partialOutage, underMaintenance } =
  LinkedPageState;
const { unknown } = LinkedPageState;
const nowMs = Date.parse('2026-12-29T14:00Z');

/** @returns a page with a list, its overall status worked out as every writer of the page does. */
function withList(model: ISiteModel, linkedPages: ISiteLinkedPage[]): ISiteModel {
  const clock = new SettableClock();
  clock.nowMs = nowMs;
  const source = { model: { ...model, linkedPages }, files: [], storedIds: [], nowMs };
  return createEmergencyMerge({ clock }).merge(source).model;
}

/** @returns a page without components whose list has these states. */
function createHub(...states: ReadonlyArray<LinkedPageState | null>): ISiteModel {
  const lines = states.map((state, index) => createLinkedPage(`line-${String(index)}`, { state }));
  return withList({ ...createGoodDayModel(), groups: [], components: [] }, lines);
}

function readIndicator(model: ISiteModel): string | undefined {
  const files = readApiV2Files(model);
  const indicator = files.get('summary')?.status?.indicator;
  expect(files.get('status')?.status?.indicator).toBe(indicator);
  return indicator;
}

describe('the list of other status pages in /api/v2 (F50, task 1855)', () => {
  it('never says none in api v2 while one of a hub is not known', () => {
    const states = Object.values(LinkedPageState);
    for (const first of [null, ...states]) {
      for (const second of [null, ...states]) {
        const hub = createHub(first, unknown, second);
        expect(readIndicator(hub), `${String(first)}, ${String(second)}`).not.toBe('none');
      }
    }
    expect(readIndicator(createHub(unknown))).toBe('minor');
    expect(readIndicator(createHub(unknown, unknown, unknown))).toBe('minor');
  });

  it('counts each state of a hub as the component status it is named after', () => {
    expect(readIndicator(createHub(operational, operational))).toBe('none');
    expect(readIndicator(createHub(operational, underMaintenance))).toBe('maintenance');
    expect(readIndicator(createHub(operational, openIncident))).toBe('minor');
    expect(readIndicator(createHub(operational, degraded))).toBe('minor');
    expect(readIndicator(createHub(operational, partialOutage))).toBe('minor');
    expect(readIndicator(createHub(operational, majorOutage))).toBe('major');
    expect(readIndicator(createHub(majorOutage, null))).toBe('critical');
  });

  it('claims nothing for a page of links alone', () => {
    const status = readApiV2Files(createHub(null, null)).get('status')?.status;

    expect(status).toEqual({
      indicator: 'none',
      description: 'This page has no state of its own.',
    });
  });

  it('passes no state on between two hubs that list each other', () => {
    for (const state of Object.values(LinkedPageState)) {
      const files = readApiV2Texts(createHub(state, operational));
      const live = JSON.stringify({ checkedAt: new Date(nowMs).toISOString() });

      expect(readLinkedSummary(files.get('summary') ?? '', live, nowMs), state).toEqual({
        ...{ state: null, failure: LinkedReadFailure.isHub },
      });
    }
  });

  it('leaves the status of a page with components to them', () => {
    const calm = createGoodDayModel();
    const model = withList(calm, [createLinkedPage('mail', { state: majorOutage })]);

    expect(model.overallStatus).toBe(calm.overallStatus);
    expect(readApiV2Files(model).get('status')?.status).toEqual({
      ...{ indicator: 'none', description: 'All Systems Operational' },
    });
    expect(model.components.map(({ shownStatus }) => shownStatus)).toEqual(
      calm.components.map(() => ComponentStatus.operational),
    );
  });

  it('leaves api v2 as it was without a list', () => {
    const model = createGoodDayModel();
    const before = readApiV2Texts(model);
    const after = readApiV2Texts({ ...model, linkedPages: [createLinkedPage('mail')] });

    expect(Object.keys(readApiV2Files(model).get('summary') ?? {})).toEqual([
      ...['page', 'components', 'incidents', 'scheduled_maintenances', 'status'],
    ]);
    expect([...before.values()].join('\n')).not.toContain('linked');
    const changedNames = [...after].filter(([name, text]) => before.get(name) !== text);
    expect(changedNames.map(([name]) => name)).toEqual(['summary']);
    const { linked_pages: _, ...rest } = JSON.parse(after.get('summary') ?? '') as IApiV2Content;
    expect(JSON.stringify(rest)).toBe(before.get('summary'));
  });

  it('lists each page with its state and since when, in the order of the page', () => {
    const summary = readApiV2Files(
      withList(createGoodDayModel(), [
        createLinkedPage('mail', { groupName: 'Suppliers', state: partialOutage, sinceMs: nowMs }),
        createLinkedPage('maps', { state: null, sinceMs: null }),
        createLinkedPage('bank', { state: unknown, sinceMs: null, stateBefore: operational }),
      ]),
    ).get('summary');

    expect(summary?.linked_pages).toEqual([
      {
        ...{ id: 'mail', name: 'mail', group: 'Suppliers', url: 'https://mail.example.com' },
        ...{ status: 'partial_outage', since: '2026-12-29T09:00:00.000-05:00' },
      },
      {
        ...{ id: 'maps', name: 'maps', group: null, url: 'https://maps.example.com' },
        ...{ status: null, since: null },
      },
      {
        ...{ id: 'bank', name: 'bank', group: null, url: 'https://bank.example.com' },
        ...{ status: 'unknown', since: null },
      },
    ]);
  });
});
