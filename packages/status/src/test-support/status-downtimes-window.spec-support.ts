import { expect, it } from 'vitest';

import { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntimeListEntry } from '../interfaces/i-downtime-list-entry.js';
import type { IDowntimeListQuery } from '../interfaces/i-downtime-list-query.js';
import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  readComponent,
} from './status-components-fixture.spec-support.js';
import {
  describeDowntime,
  goTo,
  hour,
  planDowntime,
  requireDowntimeRead,
} from './status-downtimes-fixture.spec-support.js';
import { describeOpening, expectRefused } from './status-incidents-fixture.spec-support.js';
import {
  type IStatusStoreDatabases,
  readEverything,
  readRevision,
  startMs,
} from './status-store-fixture.spec-support.js';

/** The test of a new downtime as it is read back. */
function defineOpeningTests(databases: IStatusStoreDatabases): void {
  it('plans a downtime once, with everything that happens by itself on', async () => {
    const { firstContent, secondContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    const ids = { id: 'kctbh9vrtdwd', updateId: 'abc123def456' };
    const opening = describeDowntime({ ...ids, componentIds: [api, api] });

    const record = await firstContent.downtimes.open(describeRequest('o'), opening);
    const repeat = await secondContent.downtimes.open(describeRequest('o'), opening);

    expect(repeat).toEqual(record);
    expect(await firstContent.incidents.read('page', ids.id)).toBeNull();
    expect(await requireDowntimeRead(firstContent, ids.id)).toEqual({
      ...{ id: ids.id, state: 'scheduled', name: 'Database upgrade', impact: 'maintenance' },
      ...{ impactOverride: null, origin: 'person', isAutomatic: false, isBackfilled: false },
      ...{ scheduledFor: hour(2), scheduledUntil: hour(3), startedAt: hour(2) },
      ...{ createdAt: startMs, updatedAt: startMs, publishedAt: startMs },
      ...{ monitoringAt: null, resolvedAt: null, metadataJson: null },
      components: [{ id: api, status: 'under_maintenance' }],
      steps: {
        start: { dueAt: hour(2), isOn: true, doneAt: null },
        claim: { dueAt: hour(2), isOn: true, doneAt: null },
        end: { dueAt: hour(3), isOn: true, doneAt: null },
        release: { dueAt: hour(3), isOn: true, doneAt: null },
        telling: { isReminding: true, isTellingStart: true, isTellingEnd: true },
      },
      updates: [
        {
          ...{ id: ids.updateId, state: 'scheduled', body: 'We are doing planned work.' },
          ...{
            displayAt: startMs,
            createdAt: startMs,
            editedAt: null,
            isPublic: true,
            isTellingWanted: true,
          },
          components: [],
        },
      ],
    });
  });
}

/** The tests of a window that changes. */
function defineChangeTests(databases: IStatusStoreDatabases): void {
  it('moves the end steps when it is extended', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const { id } = (await downtimes.open(describeRequest('o'), describeDowntime())).target;
    firstClock.nowMs = hour(2);
    await downtimes.update(describeRequest('s'), id, goTo('in_progress'));

    const extension = { scheduledUntil: hour(4), message: 'It takes an hour longer.' };
    const record = await downtimes.change(describeRequest('c'), id, extension);

    expect(record.replacedTexts).toEqual([
      { name: 'scheduledUntil', text: '2026-12-29T03:00:00.000Z' },
    ]);
    const downtime = await requireDowntimeRead(firstContent, id);
    expect(downtime).toMatchObject({
      ...{ state: 'in_progress', scheduledFor: hour(2), scheduledUntil: hour(4) },
      steps: {
        start: { dueAt: hour(2), doneAt: hour(2) },
        claim: { dueAt: hour(2), doneAt: hour(2) },
        end: { dueAt: hour(4), isOn: true, doneAt: null },
        release: { dueAt: hour(4), isOn: true, doneAt: null },
      },
    });
    expect(downtime.updates.at(-1)).toMatchObject({
      ...{ state: 'in_progress', body: 'It takes an hour longer.' },
    });
  });

  it('changes the components and the start until it begins, and then no more', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    const id = await planDowntime(firstContent, { componentIds: [api] });
    const move = { componentIds: [web], scheduledFor: hour(1), isEndAutomatic: false };
    await downtimes.change(describeRequest('c'), id, move);
    expect(await requireDowntimeRead(firstContent, id)).toMatchObject({
      steps: { start: { dueAt: hour(1) }, claim: { dueAt: hour(1) }, end: { isOn: false } },
    });
    firstClock.nowMs = hour(1);
    await downtimes.update(describeRequest('s'), id, goTo('in_progress'));
    expect((await readComponent(firstContent, api)).shownStatus).toBe('operational');
    expect((await readComponent(firstContent, web)).shownStatus).toBe('under_maintenance');

    const request = describeRequest('x');
    await expectRefused([
      ['downtimeBegun', downtimes.change(request, id, { scheduledFor: hour(2) })],
      ['downtimeBegun', downtimes.change(request, id, { componentIds: [api, web] })],
      ['downtimeBegun', downtimes.change(request, id, { isClaimingComponents: false })],
      // A form sends all its fields; those that are as they were do no harm.
      ['made', downtimes.change(request, id, { ...move, name: 'Upgrade' })],
    ]);
  });
}

/** The tests of what does not fit, and of two people at one downtime. */
function defineRefusalTests(databases: IStatusStoreDatabases): void {
  it('refuses what does not fit, and writes nothing', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { downtimes, incidents } = firstContent;
    const { id } = (await downtimes.open(describeRequest('o'), describeDowntime())).target;
    const outage = await incidents.open(describeRequest('i'), describeOpening('investigating'));
    const before = await readEverything(first);
    const request = describeRequest('x');
    const open = (parts: Partial<IDowntimeOpening>): Promise<unknown> =>
      downtimes.open(request, describeDowntime(parts));

    await expectRefused([
      ['windowBackwards', open({ scheduledUntil: hour(2) })],
      ['windowBackwards', downtimes.change(request, id, { scheduledUntil: hour(1) })],
      ['nameMissing', open({ name: ' ' })],
      ['messageMissing', open({ message: '' })],
      ['messageMissing', downtimes.update(request, id, goTo('scheduled', { message: ' ' }))],
      ['idTaken', open({ id })],
      ['timeInFuture', open({ displayAt: hour(1) })],
      ['Status/TargetMissing', open({ componentIds: ['absent'] })],
      ['Status/TargetMissing', downtimes.update(request, outage.target.id, goTo('cancelled'))],
    ]);

    expect(await readEverything(first)).toEqual(before);
  });

  it('asks a person whose downtime somebody else has extended', async () => {
    const { first, firstContent, secondContent } = await openComponentServers(databases);
    const opening = describeDowntime();
    const { id } = (await firstContent.downtimes.open(describeRequest('o'), opening)).target;
    const request = describeRequest('a', await readRevision(first));
    const extension = { scheduledUntil: hour(4) };
    await secondContent.downtimes.change(describeRequest('b'), id, extension);

    await expect(firstContent.downtimes.change(request, id, extension)).rejects.toMatchObject({
      changesMeanwhile: [{ action: 'change' }],
    });
  });
}

/** The test of what is done in one tap. */
function defineOneTapTests(databases: IStatusStoreDatabases): void {
  it('tells readers that it has begun, is finished or was cancelled, also without a text', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const taps = [
      ['a', 'in_progress', undefined, 'The maintenance has begun.'],
      ['a', 'completed', undefined, 'The maintenance is finished.'],
      ['b', 'cancelled', ' ', 'This maintenance was cancelled.'],
      ['c', 'cancelled', 'Not needed any more.', 'Not needed any more.'],
    ] as const;

    for (const [name, state, message, body] of taps) {
      const id = await planDowntime(firstContent, { name, id: name.repeat(12) });
      await downtimes.update(describeRequest(`${name} ${state}`), id, goTo(state, { message }));
      const { updates } = await requireDowntimeRead(firstContent, id);
      expect(updates.at(-1)).toMatchObject({ state, body, isPublic: true });
    }
  });
}

/** The test of two downtimes at one time. */
function defineOverlapTests(databases: IStatusStoreDatabases): void {
  it('shows an overlap and does not refuse it', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { downtimes, downtimeOverlaps } = firstContent;
    const [api = '', web = '', mail = ''] = await createComponents(firstContent, 'A', 'W', 'M');
    const ids: string[] = [];
    for (const [name, from, until, componentIds] of [
      ['planned', 3, 5, [api, web, mail]],
      ['running', 1, 4, [web]],
      ['cancelled', 2, 6, [api]],
      ['before', 1, 2, [api]],
      ['after', 6, 7, [api]],
      ['elsewhere', 2, 6, [mail]],
    ] as const) {
      const times = { scheduledFor: hour(from), scheduledUntil: hour(until) };
      ids.push(await planDowntime(firstContent, { name, componentIds, ...times }));
    }
    const [planned = '', running = '', cancelled = ''] = ids;
    await downtimes.update(describeRequest('s'), running, goTo('in_progress'));
    await downtimes.update(describeRequest('c'), cancelled, goTo('cancelled'));
    const wanted = {
      ...{ scheduledFor: hour(2), scheduledUntil: hour(6), componentIds: [api, web] },
    };

    const overlaps = await downtimeOverlaps.listOverlaps('page', wanted, null);

    expect(overlaps).toEqual([
      {
        ...{ id: running, name: 'running', componentIds: [web] },
        ...{ scheduledFor: hour(1), scheduledUntil: hour(4) },
      },
      {
        ...{ id: planned, name: 'planned', componentIds: [api, web].sort() },
        ...{ scheduledFor: hour(3), scheduledUntil: hour(5) },
      },
    ]);
    const { target } = await downtimes.open(describeRequest('w'), describeDowntime(wanted));
    expect(await downtimeOverlaps.listOverlaps('page', wanted, target.id)).toEqual(overlaps);
  });
}

/** The tests of the lists of the admin. */
function defineListTests(databases: IStatusStoreDatabases): void {
  it('lists what is planned from the soonest, without incidents', async () => {
    const { firstContent } = await openComponentServers(databases);
    const [api = ''] = await createComponents(firstContent, 'API');
    const later = { name: 'later', scheduledFor: hour(5), scheduledUntil: hour(6) };
    await planDowntime(firstContent, later);
    const id = await planDowntime(firstContent, { name: 'soon', componentIds: [api] });
    await firstContent.incidents.open(describeRequest('i'), describeOpening('investigating'));

    const query = { states: [IncidentState.scheduled], limit: 9, isLatestFirst: false };
    const listed = await firstContent.downtimes.list('page', query);

    expect(listed.map(({ name }) => name)).toEqual(['soon', 'later']);
    expect(listed[0]).toEqual({
      ...{ id, name: 'soon', state: 'scheduled', startedAt: hour(2), resolvedAt: null },
      ...{ scheduledFor: hour(2), scheduledUntil: hour(3) },
      components: [{ id: api, status: 'under_maintenance' }],
    });
  });

  it('lists what is over from the latest, and goes on after the last one', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { downtimes } = firstContent;
    const later = { name: 'later', scheduledFor: hour(5), scheduledUntil: hour(6) };
    for (const parts of [{ name: 'soon' }, later]) {
      const id = await planDowntime(firstContent, parts);
      await downtimes.update(describeRequest(`cancel ${parts.name}`), id, goTo('cancelled'));
    }
    const query = { states: [IncidentState.cancelled], isLatestFirst: true };

    const first = await downtimes.list('page', { ...query, limit: 1 });
    const second = await downtimes.list('page', { ...query, limit: 9, ...toCursor(first) });

    expect([...first, ...second].map(({ name }) => name)).toEqual(['later', 'soon']);
  });
}

/** @returns where the next list begins. */
function toCursor(entries: readonly IDowntimeListEntry[]): Pick<IDowntimeListQuery, 'after'> {
  const last = entries.at(-1);
  return last === undefined ? {} : { after: { id: last.id, scheduledFor: last.scheduledFor } };
}

/**
 * The tests of the window of a downtime (F50, SP-52, SP-53; design part 2 §8.1 and §8.3).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineDowntimeWindowTests(databases: IStatusStoreDatabases): void {
  defineOpeningTests(databases);
  defineChangeTests(databases);
  defineRefusalTests(databases);
  defineOneTapTests(databases);
  defineOverlapTests(databases);
  defineListTests(databases);
}
