import {
  ChangeActorKind,
  ComponentStatus,
  type IStatusReader,
  LocalTimeService,
  UptimeDayService,
  UptimeService,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IStatuspageUptime } from '../interfaces/i-statuspage-component.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IStandInAccount,
  readRecorded,
  readRecordedAccount,
} from '../test-support/statuspage-stand-in.spec-support.js';

/** A stored day of a component. */
interface IDayRow {
  day: string;
  majorSeconds: number;
  partialSeconds: number;
}

/** The day of the recording, which is over when it is imported on the morning after. */
const recordedDay = '2026-12-30';

const hourMs = 3_600_000;

/** Who changes something here after the import. */
const changeBy = { actor: { kind: ChangeActorKind.member, id: 'anna' } };

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open(readAccountWithDowntime());
});

afterEach(() => world.close());

/** Starts again with an empty database and another account. */
async function openWith(account: IStandInAccount): Promise<void> {
  await world.close();
  world = await ImportWorld.open(account);
}

/** @returns the recorded account with the downtime that Statuspage gave for it. */
function readAccountWithDowntime(): IStandInAccount {
  const account = readRecordedAccount();
  for (const name of ['uptime-one-day', 'uptime-start-moved']) {
    const { id, major_outage, partial_outage } = readRecorded<IStatuspageUptime>(name);
    account.downtime.set(`${id}/${recordedDay}`, major_outage);
    account.partialDowntime.set(`${id}/${recordedDay}`, partial_outage);
  }
  return account;
}

function readDays(reader: IStatusReader, componentId: string): Promise<IDayRow[]> {
  return reader.readAll<IDayRow>({
    sql: `SELECT day, majorSeconds, partialSeconds FROM componentDay WHERE componentId = ?1 ORDER BY day`,
    values: [componentId],
  });
}

/**
 * The figure that Statuspage shows for some days, today among them: each counts as a whole day, a partial outage at 30%, and
 * the rest is cut off. All its recorded figures fit it.
 */
function toStatuspagePercent(major: number, partial: number, dayCount: number): number {
  const lostTenths = BigInt(Math.round(major * 10 + partial * 3));
  const allTenths = BigInt(dayCount) * 864_000n;
  return Number(((allTenths - lostTenths) * 10_000n) / allTenths) / 100;
}

describe('ImportUptimeService (F50, task 1803)', () => {
  it('stores whole past days only', async () => {
    const { reader } = world.access.server.store;

    await world.bringOver();

    const days = await readDays(reader, 'component004');
    expect(days).toHaveLength(90);
    expect(days[0]?.day).toBe('2026-10-02');
    // Those without downtime are there too: nothing that comes later may count on them.
    expect(days.at(-2)).toEqual({ day: '2026-12-29', majorSeconds: 0, partialSeconds: 0 });
    expect(days.at(-1)).toEqual({ day: recordedDay, majorSeconds: 273, partialSeconds: 0 });
    // It is as old as the recording, and Statuspage gives no uptime of the other.
    expect(await readDays(reader, 'component007')).toEqual([
      { day: recordedDay, majorSeconds: 44, partialSeconds: 47 },
    ]);
    expect(await readDays(reader, 'component006')).toEqual([]);
  });

  it('stores no day that is not over in the zone of the page here', async () => {
    const { importId } = await world.read();
    const { pageId } = await world.importer.pages.write(importId);
    // There it is still the evening of the last day that was read.
    await world.contents.pageSettings.change(
      { seenRevision: null, change: { ...changeBy, id: 'zone', pageId } },
      { timeZone: 'Etc/GMT+12' },
    );

    await world.importer.components.write({ importId, pageId });
    await world.importer.uptimes.write({ importId, pageId });

    const days = await readDays(world.access.server.store.reader, 'component004');
    expect(days.at(-1)?.day).toBe('2026-12-29');
  });

  it('counts an outage on the day of the import', async () => {
    const account = readAccountWithDowntime();
    const down = { status: 'major_outage', updated_at: '2026-12-31T07:00:00Z' };
    account.components = account.components.map((one) =>
      one.id === 'component001' ? { ...one, ...down } : one,
    );
    account.incidents = [];
    await openWith(account);

    // Statuspage said at nine that it has been down since seven; here it is repaired at ten.
    await world.bringOver();
    world.access.clock.advance(hourMs);
    const repairedAtMs = world.access.clock.now().getTime();
    const pageId = account.page.id;
    await world.contents.components.change(
      { seenRevision: null, change: { ...changeBy, id: 'up', pageId } },
      'component001',
      { ownStatus: ComponentStatus.operational },
    );
    // Another one fails after the import, for an hour.
    const change = { ...changeBy, pageId };
    await world.contents.components.change(
      { seenRevision: null, change: { ...change, id: 'down' } },
      'component004',
      { ownStatus: ComponentStatus.majorOutage },
    );
    world.access.clock.advance(hourMs);

    const [first, second] = await Promise.all(
      ['component001', 'component004'].map((id) => world.findPublicComponent(id)),
    );
    // The first one counts since the day before.
    const downSeconds = (repairedAtMs - Date.parse(down.updated_at)) / 1_000;
    expect(first?.uptime?.uptimePercent).toBe(toStatuspagePercent(downSeconds, 0, 2));
    expect(second?.uptime?.uptimePercent).toBe(toStatuspagePercent(273 + 3_600, 0, 90));
  });

  it('shows no uptime from before the import when Statuspage hides it', async () => {
    const account = readAccountWithDowntime();
    account.components = account.components.map((one) =>
      one.id === 'component004' ? { ...one, showcase: false } : one,
    );
    account.incidents = [];
    await openWith(account);
    await world.bringOver();
    const pageId = account.page.id;

    await world.contents.components.change(
      { seenRevision: null, change: { ...changeBy, id: 'show', pageId } },
      'component004',
      { isUptimeShown: true },
    );
    world.access.clock.advance(hourMs);

    const { uptime } = await world.findPublicComponent('component004');
    // Only today counts. Statuspage had downtime on the day before, and nobody here knows of it.
    expect(uptime?.runs).toEqual([{ firstDay: '2026-10-03', dayCount: 89, status: null }]);
  });

  it('gives the figures that Statuspage gave for the recorded day', async () => {
    const localTimes = new LocalTimeService(world.access.clock);
    await world.bringOver();

    for (const name of ['uptime-one-day', 'uptime-start-moved']) {
      const recorded = readRecorded<IStatuspageUptime>(name);
      const { major_outage, partial_outage, uptime_percentage } = recorded;
      const { startDate, uptime } = await world.findPublicComponent(recorded.id);
      const days = localTimes
        .cutLatestDays(2, world.access.clock.now().getTime(), 'UTC')
        .slice(0, 1);
      const storedDays = uptime?.importedDays ?? [];
      const history = { startDate, storedDays, spans: [] };
      const figure = new UptimeService().workOutPercent(
        new UptimeDayService().workOutDays(history, days),
      );

      expect(figure, name).toBe(uptime_percentage);
      expect(toStatuspagePercent(major_outage, partial_outage, 1), name).toBe(uptime_percentage);
    }
    // Rounded, this one would be 100.
    const group = readRecorded<IStatuspageUptime>('uptime-group');
    expect(toStatuspagePercent(group.major_outage, group.partial_outage, 90)).toBe(
      group.uptime_percentage,
    );
  });

  it('shows for each component the uptime that Statuspage shows for the same 90 days', async () => {
    const account = readAccountWithDowntime();
    const model = account.components.find(({ id }) => id === 'component004');
    if (model === undefined) throw new Error('The account lost its component.');
    // Numbers that fall on both sides of the last digit, spread over days that Statuspage sums up in ranges.
    const seeds = Array.from({ length: 12 }, (_value, place) => place);
    account.components = seeds.map((seed) => ({
      ...{ ...model, id: `figures${String(seed).padStart(5, '0')}`, status: 'operational' },
      ...{ start_date: seed % 3 === 0 ? '2026-12-10' : '2020-01-01' },
    }));
    const expected = account.components.map(({ id, start_date }, seed) => {
      const sums = { major: 0, partial: 0 };
      for (const day of ['2026-10-04', '2026-11-30', '2026-12-10', '2026-12-29', recordedDay]) {
        // Before its first day Statuspage has no downtime of it.
        if (day < String(start_date)) continue;
        const major = (seed * 7_919 + Date.parse(day) / 86_400_000) % 3_001;
        const partial = (seed * 104_729 + Date.parse(day) / 86_400_000) % 9_001;
        account.downtime.set(`${id}/${day}`, major);
        account.partialDowntime.set(`${id}/${day}`, partial);
        sums.major += major;
        sums.partial += partial;
      }
      // From the first day to today: 90 days, or 22.
      const dayCount = start_date === '2026-12-10' ? 22 : 90;
      return [id, toStatuspagePercent(sums.major, sums.partial, dayCount)];
    });
    await openWith(account);

    await world.bringOver();

    const { components } = await world.readPublicModel();
    const shown = components.map(({ id, uptime }) => [id, uptime?.uptimePercent]);
    expect(shown.sort()).toEqual(expected);
    expect(new Set(expected.map(([, percent]) => percent)).size).toBeGreaterThan(8);
  });

  it('reads the days of the zone that Statuspage means by a name of Rails', async () => {
    const account = readAccountWithDowntime();
    account.page = { ...account.page, time_zone: 'Eastern Time (US & Canada)' };
    await openWith(account);

    await world.bringOver();

    const days = await readDays(world.access.server.store.reader, 'component004');
    expect(days).toHaveLength(90);
    expect(days.at(-1)).toMatchObject({ day: recordedDay, majorSeconds: 273 });
  });
});
