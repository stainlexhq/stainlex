import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  readSpans,
} from './status-components-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';

/** The tests of a new component's start date. */
function defineNewComponentTests(databases: IStatusStoreDatabases): void {
  it('records a component made with a start date in the past as working since that day', async () => {
    const { first, database, firstContent } = await openComponentServers(databases);
    await database.writeBatch([{ sql: "UPDATE page SET timeZone = 'Asia/Kolkata'", values: [] }]);
    const from = Date.UTC(2026, 8, 30, 18, 30);

    const working = await firstContent.components.create(describeRequest('c1'), {
      name: 'API',
      startDate: '2026-10-01',
    });
    const down = await firstContent.components.create(describeRequest('c2'), {
      name: 'Web',
      startDate: '2026-10-01',
      ownStatus: ComponentStatus.majorOutage,
    });

    expect(await readSpans(first, working.target.id)).toEqual([
      { status: 'operational', startedAt: from, endedAt: null },
    ]);
    expect(await readSpans(first, down.target.id)).toEqual([
      { status: 'operational', startedAt: from, endedAt: startMs },
      { status: 'major_outage', startedAt: startMs, endedAt: null },
    ]);
  });

  it('starts the record of a component with a later start date now', async () => {
    const { first, firstContent } = await openComponentServers(databases);

    const { target } = await firstContent.components.create(describeRequest('c1'), {
      name: 'API',
      startDate: '2027-02-01',
    });

    expect(await readSpans(first, target.id)).toEqual([
      { status: 'operational', startedAt: startMs, endedAt: null },
    ]);
  });

  it('refuses a start date that is not a day, and writes nothing', async () => {
    const { firstContent } = await openComponentServers(databases);

    for (const startDate of ['', '2026-02-30', '1 May 2026', '2026-05-01T00:00']) {
      await expect(
        firstContent.components.create(describeRequest('c1'), { name: 'API', startDate }),
      ).rejects.toMatchObject({ refusal: 'startDateUnreadable' });
    }

    expect(await firstContent.components.listWithArchived('page')).toEqual([]);
  });
}

/** The tests of a start date that moves. */
function defineMovedStartDateTests(databases: IStatusStoreDatabases): void {
  it('moves a start date back, whatever the component showed first', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    const { target: web } = await firstContent.components.create(describeRequest('web'), {
      name: 'Web',
      ownStatus: ComponentStatus.degradedPerformance,
    });
    const startDate = '2026-12-01';

    await firstContent.components.change(describeRequest('c1'), api, { startDate });
    await firstContent.components.change(describeRequest('c2'), web.id, { startDate });

    expect(await readSpans(first, api)).toEqual([
      { status: 'operational', startedAt: Date.UTC(2026, 11, 1), endedAt: null },
    ]);
    expect(await readSpans(first, web.id)).toEqual([
      { status: 'operational', startedAt: Date.UTC(2026, 11, 1), endedAt: startMs },
      { status: 'degraded_performance', startedAt: startMs, endedAt: null },
    ]);
  });

  it('refuses a start date that would hide downtime on record', async () => {
    const { first, database, firstClock, firstContent } = await openComponentServers(databases);
    const { components } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    await components.change(describeRequest('down'), api, {
      ownStatus: ComponentStatus.partialOutage,
    });
    firstClock.nowMs = startMs + 3 * 86_400_000;
    await components.change(describeRequest('up'), api, { ownStatus: ComponentStatus.operational });
    await database.writeBatch([
      {
        sql: `INSERT INTO componentDay (componentId, day, majorSeconds, partialSeconds)
  VALUES (?1, '2026-11-05', 0, 60)`,
        values: [web],
      },
    ]);
    const spans = await readSpans(first, api);

    await expect(
      components.change(describeRequest('late1'), api, { startDate: '2026-12-30' }),
    ).rejects.toMatchObject({ refusal: 'startDateAfterDowntime' });
    await expect(
      components.change(describeRequest('late2'), web, { startDate: '2026-11-06' }),
    ).rejects.toMatchObject({ refusal: 'startDateAfterDowntime' });
    await components.change(describeRequest('ok1'), api, { startDate: '2026-12-29' });
    await components.change(describeRequest('ok2'), web, { startDate: '2026-11-05' });

    expect(await readSpans(first, api)).toEqual(spans);
  });
}

/**
 * The tests of the first day that counts (F50, SP-24).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineStartDateTests(databases: IStatusStoreDatabases): void {
  defineNewComponentTests(databases);
  defineMovedStartDateTests(databases);
}
