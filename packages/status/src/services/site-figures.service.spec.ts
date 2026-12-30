import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import type { ILocalDay } from '../interfaces/i-local-day.js';
import type { ISiteComponentRow } from '../interfaces/i-site-component-row.js';
import type { ISiteRows } from '../interfaces/i-site-rows.js';
import type { ISiteSpanRow } from '../interfaces/i-site-span-row.js';
import { OverallStatusService } from './overall-status.service.js';
import { SiteFiguresService } from './site-figures.service.js';
import { UptimeService } from './uptime.service.js';
import { UptimeDayService } from './uptime-day.service.js';

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;

/** Ten days from 1 to 10 December, of which the last has just ended. */
const days: ILocalDay[] = Array.from({ length: 10 }, (_, index) => {
  const startsAt = Date.UTC(2026, 11, 1 + index);
  return {
    date: new Date(startsAt).toISOString().slice(0, 10),
    startsAt,
    endsAt: startsAt + dayMs,
  };
});

/** @returns the moment an hour of a day of December begins. */
function at(day: number, hour = 0): number {
  return Date.UTC(2026, 11, day, hour);
}

/** @returns a component on the page. */
function component(id: string, values: Partial<ISiteComponentRow> = {}): ISiteComponentRow {
  return {
    ...{ id, groupId: null, name: id, description: null, position: 1, startDate: null },
    ...{ createdAtMs: 0, updatedAtMs: 0, ownStatus: ComponentStatus.operational },
    ...{ isShownOnlyWhenDegraded: 0, isUptimeShown: 1, archivedAtMs: null },
    ...values,
  };
}

/** @returns a time a component showed a status. */
function span(
  componentId: string,
  status: ComponentStatus,
  startedAtMs: number,
  endedAtMs: number | null = null,
): ISiteSpanRow {
  return { componentId, status, startedAtMs, endedAtMs };
}

/** @returns the rows of a page with these components. */
function rowsOf(parts: Pick<ISiteRows, 'components' | 'spans'> & Partial<ISiteRows>): ISiteRows {
  return {
    page: { id: 'page', revision: 1, name: 'Acme', timeZone: 'Etc/UTC', settingsJson: '{}' },
    ...{ groups: [], importedDays: [], events: [], eventComponents: [], updates: [] },
    heldEmergencyIds: [],
    ...parts,
  };
}

const service = new SiteFiguresService(
  new OverallStatusService(),
  new UptimeDayService(),
  new UptimeService(),
);
const { majorOutage, operational, partialOutage } = ComponentStatus;

describe('SiteFiguresService (F50, task 1735)', () => {
  it('shows the open span and not the status set by hand, and leaves archived components out', () => {
    const { components, overallStatus } = service.workOutFigures(
      rowsOf({
        components: [component('api'), component('web'), component('old', { archivedAtMs: at(2) })],
        spans: [
          span('api', operational, at(1), at(10, 12)),
          span('api', partialOutage, at(10, 12)),
          span('web', operational, at(1)),
          span('old', majorOutage, at(1)),
        ],
      }),
      days,
    );

    expect([...components.keys()]).toEqual(['api', 'web']);
    expect(components.get('api')?.shownStatus).toBe(partialOutage);
    expect(overallStatus).toBe(OverallStatus.minorServiceOutage);
  });

  it('joins days that look the same, and parts them where a good day is between', () => {
    const { components } = service.workOutFigures(
      rowsOf({
        components: [component('api', { startDate: '2026-12-03' })],
        spans: [
          span('api', operational, at(1), at(4, 22)),
          span('api', majorOutage, at(4, 22), at(5, 2)),
          span('api', operational, at(5, 2), at(7)),
          span('api', majorOutage, at(7), at(7, 1)),
          span('api', operational, at(7, 1)),
        ],
        importedDays: [
          { componentId: 'api', day: '2026-12-08', majorSeconds: 0, partialSeconds: 60 },
        ],
      }),
      days,
    );

    expect(components.get('api')?.runs).toEqual([
      { firstDay: '2026-12-01', dayCount: 2, status: null },
      { firstDay: '2026-12-04', dayCount: 2, status: majorOutage },
      { firstDay: '2026-12-07', dayCount: 1, status: majorOutage },
      { firstDay: '2026-12-08', dayCount: 1, status: partialOutage },
    ]);
    // 5 hours and 30% of a minute out of 8 days.
    expect(components.get('api')?.uptimePercent).toBe(97.39);
  });

  it('gives no figures for a component of which nobody knows what it shows', () => {
    const { components } = service.workOutFigures(
      rowsOf({ components: [component('api')], spans: [] }),
      days,
    );

    expect(components.size).toBe(0);
  });
});
