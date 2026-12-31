import { ComponentStatus, type ILocalDay, LocalTimeService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { IStagedOutage } from '../interfaces/i-staged-documents.js';
import { readInstatusFixture } from '../test-support/instatus-stand-in.spec-support.js';
import {
  type IInstatusUptime,
  workOutInstatusPercent,
} from '../test-support/instatus-uptime-rule.spec-support.js';
import { InstatusWorld } from '../test-support/instatus-world.spec-support.js';
import { OutageDayService } from './outage-day.service.js';

const service = new OutageDayService();

const nowMs = Date.parse('2026-11-25T12:00:00Z');

const { degradedPerformance, majorOutage, partialOutage, underMaintenance } = ComponentStatus;

/** @returns the days of a zone up to the 25th. */
function cutDays(count: number, zoneId: string): ILocalDay[] {
  const clock = { now: (): Date => new Date(nowMs) };
  return new LocalTimeService(clock).cutLatestDays(count, nowMs, zoneId);
}

/** @returns an outage; without an end it goes on. */
function createOutage(
  status: ComponentStatus,
  startedAt: string,
  endedAt: string | null,
): IStagedOutage {
  return { componentId: 'component001', incidentId: null, status, startedAt, endedAt };
}

describe('OutageDayService (F50, task 1908)', () => {
  it('cuts an outage over midnight into the days of the page', () => {
    const outages = [createOutage(majorOutage, '2026-11-23T23:00:00Z', '2026-11-24T00:30:00Z')];

    expect(service.workOutDays(outages, cutDays(3, 'UTC'))).toEqual([
      { day: '2026-11-23', majorSeconds: 3_600, partialSeconds: 0 },
      { day: '2026-11-24', majorSeconds: 1_800, partialSeconds: 0 },
      { day: '2026-11-25', majorSeconds: 0, partialSeconds: 0 },
    ]);
    // In New York it was still the evening of the 23rd.
    expect(service.workOutDays(outages, cutDays(3, 'America/New_York'))[0]).toEqual({
      ...{ day: '2026-11-23', majorSeconds: 5_400, partialSeconds: 0 },
    });
  });

  it('counts two outages at once only once, the worse one', () => {
    const outages = [
      createOutage(partialOutage, '2026-11-24T10:00:00Z', '2026-11-24T11:00:00Z'),
      createOutage(majorOutage, '2026-11-24T10:20:00Z', '2026-11-24T10:30:00Z'),
      createOutage(partialOutage, '2026-11-24T10:25:00Z', '2026-11-24T11:10:00Z'),
      createOutage(majorOutage, '2026-11-24T10:22:00Z', '2026-11-24T10:28:00Z'),
    ];

    expect(service.workOutDays(outages, cutDays(2, 'UTC'))[0]).toEqual({
      ...{ day: '2026-11-24', majorSeconds: 600, partialSeconds: 3_600 },
    });
  });

  it('counts one that goes on until the reading, and neither slowness nor maintenance', () => {
    const outages = [
      createOutage(partialOutage, '2026-11-25T11:59:30Z', null),
      createOutage(degradedPerformance, '2026-11-24T10:00:00Z', null),
      createOutage(underMaintenance, '2026-11-24T10:00:00Z', '2026-11-24T11:00:00Z'),
    ];

    expect(service.workOutDays(outages, cutDays(2, 'UTC'))).toEqual([
      { day: '2026-11-24', majorSeconds: 0, partialSeconds: 0 },
      { day: '2026-11-25', majorSeconds: 0, partialSeconds: 30 },
    ]);
  });
});

describe('the uptime of a whole account (F50, task 1908)', () => {
  let world: InstatusWorld;

  beforeEach(async () => {
    world = await InstatusWorld.open();
  });

  afterEach(() => world.close());

  it('gives every figure of Instatus by its rule from what is staged', async () => {
    const { importId } = await world.read();
    const outages = await world.listDocuments(importId, ImportItemKind.outage);
    const incidents = await world.listDocuments(importId, ImportItemKind.incident);
    let figureCount = 0;
    for (const name of ['90-days', '30-days', 'two-days', 'one-day', 'one-day-own-percentage']) {
      const { components, end, start } = readInstatusFixture<IInstatusUptime>(`uptime-${name}`);
      const range = { startMs: Date.parse(start), endMs: Date.parse(end) };
      const single = components.flatMap((one) => (one.isParent ? one.children : [one]));
      for (const { id, uptime } of single) {
        const ofComponent = outages.filter(({ componentId }) => componentId === id);
        expect(workOutInstatusPercent(ofComponent, incidents, range), `${name} ${id}`).toBe(uptime);
        figureCount += 1;
      }
    }
    expect(figureCount).toBe(35);
  });

  it('counts no outage that is not published', async () => {
    const { importId } = await world.read();
    const down = (await world.listDocuments(importId, ImportItemKind.uptime)).filter(
      ({ majorSeconds, partialSeconds }) => (majorSeconds ?? 0) + (partialSeconds ?? 0) > 0,
    );

    // On the 27th the North Mooring was down for an hour, which only the team may know.
    expect(
      down.map(({ componentId, firstDay, lastDay, majorSeconds, partialSeconds }) => [
        ...[componentId.slice(3, 10), firstDay, lastDay, majorSeconds, partialSeconds],
      ]),
    ).toEqual([
      ['fog0000', '2026-11-23', '2026-11-23', 2_400, 1_200],
      ['fog0000', '2026-11-24', '2026-11-24', 0, 1_800],
      ['harbour', '2026-11-23', '2026-11-23', 2_400, 1_200],
      ['harbour', '2026-11-24', '2026-11-24', 0, 1_800],
      ['lantern', '2026-11-26', '2026-11-26', 0, 7_200],
    ]);
    const hidden = readInstatusFixture<IJsonObject[]>('outages').filter(
      ({ visibilityState }) => visibilityState !== 'PUBLISHED',
    );
    expect(hidden).toHaveLength(2);
    // The Quiet Buoy was down today, for the team only too.
    const today = await world.listDocuments(importId, ImportItemKind.dayUnderWay);
    expect(today.map(({ componentId }) => componentId)).toEqual(['cm0south00000000000000000']);
  });
});
