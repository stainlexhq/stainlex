import { expect, it } from 'vitest';

import type { IDowntimeChange } from '../interfaces/i-downtime-change.js';
import { buildClockwork } from './status-clock-fixture.spec-support.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import { describeDowntime, hour } from './status-downtimes-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';
import {
  addPerson,
  addUpdate,
  type ITellingServers,
  minuteMs,
  openIncident,
  openTellingServers,
  publishAll,
  readDeliveries,
  readNotices,
  toId,
} from './status-telling-fixture.spec-support.js';

/** The id of the downtime of these tests. */
const planId = toId('plan');

/** Shows the page to readers, lets go what may go, and gives who is to be told. */
async function release(servers: ITellingServers): Promise<string[]> {
  await publishAll(servers.database);
  await servers.firstClockwork.noticeRelease.releaseDue('page');
  return readDeliveries(servers);
}

/** Notes that every message of now went out. */
async function sendAll({ database }: ITellingServers): Promise<void> {
  await database.writeBatch([{ sql: "UPDATE delivery SET state = 'sent'", values: [] }]);
}

/** Switches the telling of an update of an incident on or off. */
async function switchTelling(
  { firstContent }: ITellingServers,
  incidentId: string,
  update: string,
  isTellingWanted: boolean,
): Promise<void> {
  const request = describeRequest(`${update} ${String(isTellingWanted)}`);
  await firstContent.incidents.editUpdate(request, incidentId, toId(update), { isTellingWanted });
}

/** Opens a page with one person for each component, one for both and one for the whole page, and plans a downtime of the first. */
async function openWithPlan(databases: IStatusStoreDatabases): Promise<ITellingServers> {
  const servers = await openTellingServers(databases);
  const { componentId, firstContent, otherComponentId } = servers;
  await addPerson(servers, 'api', { componentIds: [componentId] });
  await addPerson(servers, 'both', { componentIds: [componentId, otherComponentId] });
  await addPerson(servers, 'web', { componentIds: [otherComponentId] });
  await addPerson(servers, 'whole');
  const ids = { id: planId, updateId: toId('planned') };
  const opening = describeDowntime({ ...ids, componentIds: [componentId] });
  await firstContent.downtimes.open(describeRequest('plan'), opening);
  return servers;
}

/** Changes the downtime. */
async function changePlan(
  { firstContent }: ITellingServers,
  id: string,
  fields: IDowntimeChange,
): Promise<void> {
  await firstContent.downtimes.change(describeRequest(id), planId, fields);
}

/** Switches the telling of an update of the downtime on or off. */
async function switchPlan(
  { firstContent }: ITellingServers,
  update: string,
  isTellingWanted: boolean,
): Promise<void> {
  const request = describeRequest(`${update} ${String(isTellingWanted)}`);
  await firstContent.downtimes.editUpdate(request, planId, toId(update), { isTellingWanted });
}

/** The tests of which of two updates is the newer one: the page says it, and not the order in which they were written. */
function defineOrderTests(databases: IStatusStoreDatabases): void {
  it('tells the newest update by its time, when one that was written later is dated before it', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'ada');
    const startedAt = startMs - 9 * minuteMs;
    const id = await openIncident(servers, 'back', { startedAt, displayAt: startedAt });
    await addUpdate(servers, id, 'newest');
    await addUpdate(servers, id, 'backdated', { displayAt: startMs - minuteMs });

    expect(await release(servers)).toEqual(['newest to ada']);
  });

  it('lets no older update follow a newer one, when its telling is switched on late', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'ada');
    // All of one moment: then the one that was written later is the newer one.
    const id = await openIncident(servers, 'late', { isTellingWanted: false });
    await addUpdate(servers, id, 'newest');
    await switchTelling(servers, id, 'late1', true);
    expect(await release(servers)).toEqual(['newest to ada']);

    await switchTelling(servers, id, 'late1', false);
    await switchTelling(servers, id, 'late1', true);
    expect(await release(servers)).toEqual(['newest to ada']);
  });
}

/** The tests of a newest update that nobody is to hear of after all. */
function defineReopenTests(databases: IStatusStoreDatabases): void {
  it('tells the earlier update when the newest is taken back before anybody was told', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'ada');
    const id = await openIncident(servers, 'one');
    await addUpdate(servers, id, 'two');
    await addUpdate(servers, id, 'three');
    expect(await release(servers)).toEqual(['three to ada']);

    await switchTelling(servers, id, 'three', false);
    expect(await release(servers)).toEqual(['two to ada']);
    await switchTelling(servers, id, 'two', false);
    expect(await release(servers)).toEqual(['one1 to ada']);
  });

  it('takes a notice back while nobody was told, though it was refused or dropped for some', async () => {
    const cases = {
      ...{ waiting: 0, refused: 0, dropped: 0, expired: 0 },
      ...{ sending: 1, sent: 1, uncertain: 1, replaced: 1 },
    };
    for (const [state, keptCount] of Object.entries(cases)) {
      const servers = await openTellingServers(databases);
      await addPerson(servers, 'ada');
      await addPerson(servers, 'ben');
      const id = await openIncident(servers, 'one');
      await release(servers);
      const sql = `UPDATE delivery SET state = '${state}' WHERE subscriberId = 'ada'`;
      await servers.database.writeBatch([{ sql, values: [] }]);

      await switchTelling(servers, id, 'one1', false);

      expect([state, (await readNotices(servers)).length]).toEqual([state, keptCount]);
    }
  });

  it('does not tell of an earlier update again that had gone out, or that had nobody to tell', async () => {
    const servers = await openTellingServers(databases);
    const id = await openIncident(servers, 'one');
    expect(await release(servers)).toEqual([]);
    await addPerson(servers, 'ada');
    await addUpdate(servers, id, 'two');
    expect(await release(servers)).toEqual(['two to ada']);

    await switchTelling(servers, id, 'two', false);

    expect(await release(servers)).toEqual([]);
  });
}

/** Who hears of the downtime before it is changed. */
const first = ['planned to api', 'planned to both', 'planned to whole'];

/** The tests of a planned downtime that gets components without a word. */
function defineSpreadTests(databases: IStatusStoreDatabases): void {
  it('lets no older update go while the newest waits to go out once more', async () => {
    const servers = await openWithPlan(databases);
    const { componentId, database, firstClock, gate, otherComponentId } = servers;
    const quiet = { message: 'New.', isTellingWanted: false };
    await changePlan(servers, 'quiet', { ...quiet, updateId: toId('newest') });
    await switchPlan(servers, 'planned', false);
    await switchPlan(servers, 'newest', true);
    await release(servers);
    await changePlan(servers, 'add', { componentIds: [componentId, otherComponentId] });
    // After a restart the newest waits for the catch-up, and what a person does now does not.
    firstClock.nowMs += minuteMs;
    gate.isOpen = false;
    const restarted = buildClockwork(database, firstClock, gate);
    await switchPlan(servers, 'planned', true);
    await publishAll(database);
    await restarted.noticeRelease.releaseDue('page');

    expect(await readDeliveries(servers)).toEqual(
      first.map((line) => line.replace('planned', 'newest')),
    );
  });

  it('tells whoever chose a component that joins a downtime the newest update, and nobody twice', async () => {
    const servers = await openWithPlan(databases);
    const componentIds = [servers.componentId, servers.otherComponentId];
    expect(await release(servers)).toEqual(first);
    await sendAll(servers);

    await changePlan(servers, 'add', { componentIds });
    expect(await release(servers)).toEqual([...first, 'planned to web'].toSorted());
    const waiting = {
      sql: "SELECT subscriberId FROM delivery WHERE state = 'waiting'",
      values: [],
    };
    expect(await servers.database.readAll(waiting)).toEqual([{ subscriberId: 'web' }]);

    await sendAll(servers);
    await changePlan(servers, 'drop', { componentIds: [servers.componentId] });
    await changePlan(servers, 'add again', { componentIds });
    await release(servers);
    expect(await servers.database.readAll(waiting)).toEqual([]);
    expect(await readNotices(servers)).toMatchObject([{ countsJson: '{"sent":4}' }]);
  });

  it('knows who had the update also after the deliveries were cleaned up', async () => {
    const servers = await openWithPlan(databases);
    const { componentId, database, otherComponentId } = servers;
    await release(servers);
    await database.writeBatch([
      { sql: `UPDATE notice SET finishedAt = 1, countsJson = '{"sent":3}'`, values: [] },
      { sql: 'DELETE FROM delivery', values: [] },
    ]);

    await changePlan(servers, 'add', { componentIds: [componentId, otherComponentId] });

    expect(await release(servers)).toEqual(['planned to web']);
    expect(await readNotices(servers)).toMatchObject([{ countsJson: '{"sent":3}' }]);
  });
}

/** The tests of when a component joins or leaves, and of a change that people do not hear of. */
function defineMembershipTests(databases: IStatusStoreDatabases): void {
  it('tells all of them once when the component joins before anybody was told', async () => {
    const servers = await openWithPlan(databases);
    const { componentId, otherComponentId } = servers;

    await changePlan(servers, 'add', { componentIds: [componentId, otherComponentId] });

    expect(await release(servers)).toEqual([...first, 'planned to web'].toSorted());
  });

  it('still tells whoever chose a component that left, when another joins before anybody was told', async () => {
    const servers = await openWithPlan(databases);
    await release(servers);
    const swap = { componentIds: [], message: 'Not the API.', updateId: toId('left') };
    await changePlan(servers, 'leave', swap);

    await changePlan(servers, 'join', { componentIds: [servers.otherComponentId] });

    const all = ['api', 'both', 'web', 'whole'].map((person) => `left to ${person}`);
    expect(await release(servers)).toEqual([...all, ...first]);
  });

  it('tells only whoever chose the new component of an update from before there were notices', async () => {
    const servers = await openWithPlan(databases);
    const { componentId, database, otherComponentId } = servers;
    await database.writeBatch([{ sql: 'DELETE FROM notice', values: [] }]);

    await changePlan(servers, 'add', { componentIds: [componentId, otherComponentId] });

    expect(await release(servers)).toEqual(['planned to web']);
  });

  it('tells nobody when a downtime moves without a message, or its maker wants nobody told', async () => {
    const servers = await openWithPlan(databases);
    const { componentId, otherComponentId } = servers;
    await release(servers);

    await changePlan(servers, 'move', { scheduledUntil: hour(5) });
    const quiet = { isTellingWanted: false, componentIds: [componentId, otherComponentId] };
    await changePlan(servers, 'quiet', quiet);

    expect(await release(servers)).toEqual(first);
  });

  it('tells whoever chose a component that leaves a downtime of the update that says so', async () => {
    const servers = await openWithPlan(databases);
    const { otherComponentId } = servers;
    await release(servers);

    const swap = { componentIds: [otherComponentId], message: 'Not the API.' };
    await changePlan(servers, 'swap', { ...swap, updateId: toId('swapped') });
    const people = ['api', 'both', 'web', 'whole'];
    const all = [...first, ...people.map((person) => `swapped to ${person}`)];
    expect(await release(servers)).toEqual(all);

    const later = { message: 'Still on.', updateId: toId('later') };
    await changePlan(servers, 'later', later);
    expect(await release(servers)).not.toContain('later to api');
  });
}

/**
 * The tests of what is told when somebody corrects what was said, or whom it concerns (F50, design part 2 §10.2 and §10.3).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineTellingCorrectionTests(databases: IStatusStoreDatabases): void {
  defineOrderTests(databases);
  defineReopenTests(databases);
  defineSpreadTests(databases);
  defineMembershipTests(databases);
}
