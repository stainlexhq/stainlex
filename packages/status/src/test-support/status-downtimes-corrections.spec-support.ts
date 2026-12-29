import { expect, it } from 'vitest';

import {
  createComponents,
  describeRequest,
  openComponentServers,
  readComponent,
  readSpans,
} from './status-components-fixture.spec-support.js';
import {
  goTo,
  hour,
  planDowntime,
  requireDowntimeRead,
} from './status-downtimes-fixture.spec-support.js';
import { countRows, expectRefused } from './status-incidents-fixture.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

/** The tests of an update that is corrected. */
function defineEditTests(databases: IStatusStoreDatabases): void {
  it('corrects the text and the time of an update, also when the downtime is over', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const id = await planDowntime(firstContent, { componentIds: [api] });
    firstClock.nowMs = hour(2);
    await downtimes.update(describeRequest('s'), id, goTo('in_progress'));
    firstClock.nowMs = hour(5);
    const [updateId, message] = ['theendtheend', 'Done at four.'];
    await downtimes.update(describeRequest('e'), id, goTo('completed', { updateId }));

    const record = await downtimes.editUpdate(describeRequest('c'), id, updateId, {
      ...{ message, displayAt: hour(4) },
    });

    expect(record.replacedTexts).toEqual([
      { name: 'message', text: 'Now.' },
      { name: 'displayAt', text: '2026-12-29T05:00:00.000Z' },
    ]);
    const downtime = await requireDowntimeRead(firstContent, id);
    expect(downtime).toMatchObject({ state: 'completed', resolvedAt: hour(4) });
    expect(downtime.updates.at(-1)).toMatchObject({ body: 'Done at four.', editedAt: hour(5) });
    expect(await readSpans(first, api)).toContainEqual({
      ...{ status: 'under_maintenance', startedAt: hour(2), endedAt: hour(4) },
    });
  });

  it('starts with its components in any order, and gives it another end, in one change', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const componentIds = await createComponents(firstContent, 'API', 'Web');
    const id = await planDowntime(firstContent, { componentIds });
    firstClock.nowMs = hour(2);
    await downtimes.change(describeRequest('s'), id, {
      ...{ ...goTo('in_progress'), message: undefined, scheduledUntil: hour(5) },
    });
    const same = { componentIds: componentIds.toReversed(), name: 'Longer upgrade' };

    await downtimes.change(describeRequest('n'), id, same);

    const downtime = await requireDowntimeRead(firstContent, id);
    expect(downtime).toMatchObject({ name: 'Longer upgrade', state: 'in_progress' });
    expect([downtime.scheduledUntil, downtime.updates.length]).toEqual([hour(5), 2]);
    const fewer = { componentIds: componentIds.slice(1) };
    await expectRefused([['downtimeBegun', downtimes.change(describeRequest('f'), id, fewer)]]);
  });

  it('refuses a correction that does not fit', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const id = await planDowntime(firstContent, { updateId: 'abc123def456' });
    const request = describeRequest('x');

    await expectRefused([
      ['messageMissing', downtimes.editUpdate(request, id, 'abc123def456', { message: ' ' })],
      ['timeInFuture', downtimes.editUpdate(request, id, 'abc123def456', { displayAt: hour(1) })],
      ['updateMissing', downtimes.editUpdate(request, id, 'absent', { message: 'New' })],
      ['Status/TargetMissing', downtimes.editUpdate(request, 'absent', 'absent', {})],
    ]);
  });
}

/** The test of a downtime that is deleted. */
function defineDeleteTests(databases: IStatusStoreDatabases): void {
  it('deletes a downtime, and keeps its text in the log and what its components showed', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const id = await planDowntime(firstContent, { componentIds: [api] });
    firstClock.nowMs = hour(2);
    await downtimes.update(describeRequest('s'), id, goTo('in_progress'));
    firstClock.nowMs = hour(3);

    const record = await downtimes.delete(describeRequest('d'), id);

    expect(record.replacedTexts).toEqual([
      { name: 'name', text: 'Database upgrade' },
      { name: 'state', text: 'in_progress' },
      { name: 'scheduledFor', text: '2026-12-29T02:00:00.000Z' },
      { name: 'scheduledUntil', text: '2026-12-29T03:00:00.000Z' },
      { name: 'message', text: 'We are doing planned work.' },
      { name: 'displayAt', text: '2026-12-29T00:00:00.000Z' },
      { name: 'message', text: 'Now.' },
      { name: 'displayAt', text: '2026-12-29T02:00:00.000Z' },
    ]);
    expect(await downtimes.read('page', id)).toBeNull();
    expect(await countRows(first, 'incidentUpdate', `incidentId = '${id}'`)).toBe(0);
    expect(await readSpans(first, api)).toEqual([
      { status: 'operational', startedAt: hour(0), endedAt: hour(2) },
      { status: 'under_maintenance', startedAt: hour(2), endedAt: hour(3) },
      { status: 'operational', startedAt: hour(3), endedAt: null },
    ]);
    expect((await readComponent(firstContent, api)).ownStatus).toBe('operational');
  });
}

/**
 * The tests of a downtime that is corrected or deleted (F50, SP-33, SP-34, SP-53).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineDowntimeCorrectionTests(databases: IStatusStoreDatabases): void {
  defineEditTests(databases);
  defineDeleteTests(databases);
}
