import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IImportedComponent } from '../interfaces/i-imported-component.js';
import {
  describeRequest,
  openComponentServers,
  readSpans,
} from './status-components-fixture.spec-support.js';
import { describeOpening } from './status-incidents-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';

const dayMs = 86_400_000;

/** @returns a component as an import brings it, with parts replaced. */
function describeImported(parts: Partial<IImportedComponent> = {}): IImportedComponent {
  return {
    ...{ id: 'component001', groupId: null, name: 'API', description: null, position: 1 },
    ...{ createdAtMs: startMs - 5 * dayMs, updatedAtMs: startMs - 2 * dayMs },
    ...{ ownStatus: ComponentStatus.operational, ownStatusSinceMs: startMs - 2 * dayMs },
    ...{ startDate: '2026-12-01', isUptimeShown: true, isShownOnlyWhenDegraded: false },
    ...parts,
  };
}

/**
 * The tests of components that come from another status page (F50, design part 3 §13).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineComponentImportTests(databases: IStatusStoreDatabases): void {
  it('records an imported component as working from its first day until it got its status', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const down = { ownStatus: ComponentStatus.majorOutage };

    await firstContent.componentImports.writeComponents(describeRequest('i1'), [
      describeImported(),
      describeImported({ id: 'component002', ...down }),
      // Of these two nobody can say that they ever worked, or what they showed before now.
      describeImported({ id: 'component003', ...down, ownStatusSinceMs: 0 }),
      describeImported({ id: 'component004', startDate: '2027-01-02' }),
      describeImported({ id: 'component005', startDate: null }),
    ]);

    const [firstDay, since] = [Date.UTC(2026, 11, 1), startMs - 2 * dayMs];
    expect(await readSpans(first, 'component001')).toEqual([
      { status: 'operational', startedAt: firstDay, endedAt: null },
    ]);
    expect(await readSpans(first, 'component002')).toEqual([
      { status: 'operational', startedAt: firstDay, endedAt: since },
      { status: 'major_outage', startedAt: since, endedAt: null },
    ]);
    expect(await readSpans(first, 'component003')).toEqual([
      { status: 'major_outage', startedAt: firstDay, endedAt: null },
    ]);
    expect(await readSpans(first, 'component004')).toEqual([
      { status: 'operational', startedAt: startMs, endedAt: null },
    ]);
    expect(await readSpans(first, 'component005')).toEqual([
      { status: 'operational', startedAt: startMs - 5 * dayMs, endedAt: null },
    ]);
  });

  it('writes an imported component over itself, and leaves what only this page knows', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { componentImports, components } = firstContent;
    const group = {
      ...{ id: 'group0000001', name: 'Payments', description: null, position: 3 },
      ...{ createdAtMs: 1, updatedAtMs: 2 },
    };
    await componentImports.writeComponents(describeRequest('i1'), [
      describeImported({ ownStatus: ComponentStatus.majorOutage, groupId: 'group0000001' }),
    ]);
    await components.change(describeRequest('c1'), 'component001', { isAutomatic: true });
    // The group was not there yet, so the component stood by itself.
    expect((await components.list('page'))[0]?.groupId).toBeNull();

    await componentImports.writeGroups(describeRequest('i2'), [group]);
    await componentImports.writeGroups(describeRequest('i3'), [{ ...group, name: 'Money' }]);
    await componentImports.writeComponents(describeRequest('i4'), [
      describeImported({ name: 'Public API', groupId: 'group0000001', position: 7 }),
    ]);

    expect(await components.list('page')).toMatchObject([
      { name: 'Public API', groupId: 'group0000001', position: 7, isAutomatic: true },
    ]);
    expect(await firstContent.componentGroups.list('page')).toMatchObject([
      { name: 'Money', position: 3, createdAt: 1, updatedAt: 2 },
    ]);
    expect(await readSpans(first, 'component001')).toEqual([
      { status: 'operational', startedAt: Date.UTC(2026, 11, 1), endedAt: null },
    ]);
  });
}

/**
 * The tests of what an import leaves alone, does not know, and corrects.
 *
 * @param databases - opens the adapter's databases.
 */
export function defineComponentImportLimitTests(databases: IStatusStoreDatabases): void {
  it('keeps the descriptions here when the old page has none', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { componentGroups, componentImports, components } = firstContent;
    const group = {
      ...{ id: 'group0000001', name: 'Payments', description: null, position: 3 },
      ...{ createdAtMs: 1, updatedAtMs: 2 },
    };
    const description = 'Typed here';
    await componentImports.writeGroups(describeRequest('i1'), [group]);
    await componentImports.writeComponents(describeRequest('i2'), [describeImported()]);
    await componentGroups.change(describeRequest('c1'), group.id, { description });
    await components.change(describeRequest('c2'), 'component001', { description });

    for (const empty of [null, ' ']) {
      const parts = { description: empty };
      await componentImports.writeGroups(describeRequest(`g${String(empty)}`), [
        { ...group, ...parts },
      ]);
      await componentImports.writeComponents(describeRequest(`p${String(empty)}`), [
        describeImported(parts),
      ]);
    }

    expect(await componentGroups.list('page')).toMatchObject([{ description }]);
    expect(await components.list('page')).toMatchObject([{ description }]);
  });

  it('knows nothing of a component before the import when the old page hides its uptime', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const hidden = { isUptimeShown: false };

    await firstContent.componentImports.writeComponents(describeRequest('i1'), [
      describeImported(hidden),
      describeImported({
        ...{ ...hidden, id: 'component002' },
        ownStatus: ComponentStatus.majorOutage,
      }),
    ]);

    expect(await readSpans(first, 'component001')).toEqual([
      { status: 'operational', startedAt: startMs, endedAt: null },
    ]);
    expect(await readSpans(first, 'component002')).toEqual([
      { status: 'major_outage', startedAt: startMs, endedAt: null },
    ]);
  });
}

/**
 * The test of a second import that changes the record of a component (F50, task 1807).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineComponentAgainTests(databases: IStatusStoreDatabases): void {
  it('takes an earlier first day and a new status in one import, though a longer outage is on record', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { componentImports, incidents } = firstContent;
    await componentImports.writeComponents(describeRequest('i1'), [
      describeImported({ startDate: '2026-12-10' }),
    ]);
    const down = { id: 'component001', status: ComponentStatus.majorOutage };
    // It began before the component has a record.
    await incidents.open(
      describeRequest('o1'),
      describeOpening('investigating', { startedAt: Date.UTC(2026, 11, 2), components: [down] }),
    );
    firstClock.nowMs += dayMs;

    await componentImports.writeComponents(describeRequest('i2'), [
      describeImported({
        ...{ startDate: '2026-12-01', ownStatus: ComponentStatus.majorOutage },
        ownStatusSinceMs: startMs,
      }),
    ]);

    const spans = await readSpans(first, 'component001');
    expect(spans.map(({ startedAt, status }) => [status, startedAt])).toEqual([
      ['operational', Date.UTC(2026, 11, 1)],
      ['major_outage', Date.UTC(2026, 11, 2)],
    ]);
  });
}

/**
 * The tests of the downtime of past days.
 *
 * @param databases - opens the adapter's databases.
 */
export function defineComponentDayImportTests(databases: IStatusStoreDatabases): void {
  it('writes a day again when the old page has corrected it', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { componentDayImports, componentImports } = firstContent;
    const day = { componentId: 'component001', day: '2026-12-20' };
    await componentImports.writeComponents(describeRequest('i1'), [describeImported()]);

    await componentDayImports.write(describeRequest('i2'), [
      { ...day, majorSeconds: 600, partialSeconds: 0 },
    ]);
    await componentDayImports.write(describeRequest('i3'), [
      { ...day, majorSeconds: 60, partialSeconds: 5 },
    ]);

    expect(
      await first.reader.readAll<object>({
        sql: 'SELECT day, majorSeconds, partialSeconds FROM componentDay',
        values: [],
      }),
    ).toEqual([{ day: '2026-12-20', majorSeconds: 60, partialSeconds: 5 }]);
  });
}
