import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import { say } from './status-incidents-fixture.spec-support.js';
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
  suppress,
  toId,
} from './status-telling-fixture.spec-support.js';

const { resolved } = IncidentState;

/** Shows the page to readers, and lets go what may go. */
async function release({ database, firstClockwork }: ITellingServers): Promise<void> {
  await publishAll(database);
  await firstClockwork.noticeRelease.releaseDue('page');
}

/** Adds people who chose all there is to choose, and people who must get nothing. */
async function addEverybody(servers: ITellingServers): Promise<void> {
  const { componentId, otherComponentId } = servers;
  const both = [componentId, otherComponentId];
  await addPerson(servers, 'whole');
  await addPerson(servers, 'everything', { componentIds: both, isWholePage: true });
  await addPerson(servers, 'both', { componentIds: both });
  await addPerson(servers, 'one', { componentIds: [componentId] });
  await addPerson(servers, 'other', { componentIds: [otherComponentId] });
  for (const state of ['unconfirmed', 'quarantined', 'held']) {
    await addPerson(servers, state, { state });
  }
  await addPerson(servers, 'phone', { channel: 'sms' });
  await addPerson(servers, 'gone');
  await suppress(servers, 'gone');
}

/** The tests of who is told. */
function definePeopleTests(databases: IStatusStoreDatabases): void {
  it('makes one delivery per person, whatever they chose', async () => {
    const servers = await openTellingServers(databases);
    const { componentId, otherComponentId } = servers;
    await addEverybody(servers);
    const components = [say(componentId, 'major_outage'), say(otherComponentId, 'major_outage')];
    await openIncident(servers, 'all', { components });
    await openIncident(servers, 'web', { components: [say(otherComponentId, 'major_outage')] });
    await openIncident(servers, 'none', { components: [] });
    await release(servers);

    expect(await readDeliveries(servers)).toEqual([
      ...['both', 'everything', 'one', 'other', 'whole'].map((person) => `all1 to ${person}`),
      ...['everything', 'whole'].map((person) => `none1 to ${person}`),
      ...['both', 'everything', 'other', 'whole'].map((person) => `web1 to ${person}`),
    ]);
  });

  it('asks somebody who has not confirmed to confirm, and tells them nothing else', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'new', { state: 'unconfirmed' });
    await addPerson(servers, 'known');
    const sql = `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
  VALUES (?1, 'page', 'subscriber', ?2, ?3, ?1, 1, '{}', ?4)`;
    await servers.first.outsideWrites.write([
      { sql, values: ['confirm', 'new', 'confirm', startMs] },
      { sql, values: ['manage', 'known', 'manage', startMs] },
      { sql, values: ['early', 'new', 'manage', startMs] },
    ]);

    await servers.firstClockwork.noticeRelease.releaseDue('page');

    expect(await readDeliveries(servers)).toEqual(['confirm to new', 'manage to known']);
  });
}

/** The tests of what nobody is told of. */
function defineSilenceTests(databases: IStatusStoreDatabases): void {
  it('tells nobody of a backfill or a status change without an incident', async () => {
    const servers = await openTellingServers(databases);
    const { componentId, firstContent } = servers;
    await addPerson(servers, 'ada');
    const past = { state: resolved, startedAt: startMs - minuteMs, displayAt: startMs };
    await openIncident(servers, 'past', past);
    await addUpdate(servers, toId('past'), 'more');
    const { monitor } = ChangeActorKind;
    await openIncident(servers, 'draft', { state: IncidentState.draft }, monitor);
    await addUpdate(servers, toId('draft'), 'over', {
      state: IncidentState.withdrawn,
      maker: monitor,
    });
    await addUpdate(servers, toId('draft'), 'published', { state: resolved });
    await firstContent.components.change(describeRequest('status'), componentId, {
      ownStatus: ComponentStatus.majorOutage,
    });

    await release(servers);

    expect(await readNotices(servers)).toEqual([]);
    expect(await readDeliveries(servers)).toEqual([]);
  });

  it('tells nobody of what an import writes, or of an update whose maker wants nobody told', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'ada');
    const past = { state: resolved, startedAt: startMs - minuteMs, displayAt: startMs };
    await openIncident(servers, 'import', past, ChangeActorKind.import);
    await openIncident(servers, 'quiet', { isTellingWanted: false });
    await release(servers);
    expect(await readNotices(servers)).toEqual([]);

    await addUpdate(servers, toId('quiet'), 'loud');
    await release(servers);
    expect(await readDeliveries(servers)).toEqual(['loud to ada']);
  });
}

/** The tests of which update people get. */
function defineNewestTests(databases: IStatusStoreDatabases): void {
  it('tells the newest update once when an incident spreads', async () => {
    const servers = await openTellingServers(databases);
    const { componentId, otherComponentId, firstClockwork } = servers;
    await addPerson(servers, 'one', { componentIds: [componentId] });
    await addPerson(servers, 'other', { componentIds: [otherComponentId] });
    const id = await openIncident(servers, 'spread');
    await release(servers);
    expect(await readDeliveries(servers)).toEqual(['spread1 to one']);

    const components = [say(otherComponentId, 'partial_outage')];
    await addUpdate(servers, id, 'spreads', { components });
    await release(servers);
    await firstClockwork.noticeRelease.releaseDue('page');

    const all = ['spread1 to one', 'spreads to one', 'spreads to other'];
    expect(await readDeliveries(servers)).toEqual(all);
  });

  it('tells whoever chose the new component nothing older, also when the older text goes later', async () => {
    const servers = await openTellingServers(databases);
    const { otherComponentId, database, firstClockwork } = servers;
    await addPerson(servers, 'other', { componentIds: [otherComponentId] });
    const id = await openIncident(servers, 'spread');
    await publishAll(database);
    const components = [say(otherComponentId, 'partial_outage')];
    await addUpdate(servers, id, 'spreads', { components });

    await firstClockwork.noticeRelease.releaseDue('page');
    const isDone = (await readNotices(servers)).map(({ finishedAt }) => finishedAt !== null);
    expect(isDone).toEqual([true, false]);
    expect(await readDeliveries(servers)).toEqual([]);

    await release(servers);
    expect(await readDeliveries(servers)).toEqual(['spreads to other']);
  });

  it('sends the newest of the updates that waited together, and no earlier one of what is over', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'ada');
    const id = await openIncident(servers, 'busy');
    await addUpdate(servers, id, 'busy2');
    const other = await openIncident(servers, 'short');
    await addUpdate(servers, other, 'short2', { state: resolved, isTellingWanted: false });

    await release(servers);

    expect(await readDeliveries(servers)).toEqual(['busy2 to ada']);
    const over = { fannedOutAt: startMs, finishedAt: startMs, countsJson: '{}' };
    expect(await readNotices(servers)).toMatchObject([
      { occasion: 'busy1', ...over },
      { occasion: 'busy2', fannedOutAt: startMs, finishedAt: null, countsJson: null },
      { occasion: 'short1', ...over },
    ]);
  });
}

/** @returns what switches the telling of an update, lets go what may go, and gives who is to be told then. */
function createSwitch(
  servers: ITellingServers,
  incidentId: string,
  updateId: string,
): (isTellingWanted: boolean) => Promise<string[]> {
  let count = 0;
  return async (isTellingWanted) => {
    count += 1;
    const request = describeRequest(`edit ${String(count)}`);
    const { incidents } = servers.firstContent;
    await incidents.editUpdate(request, incidentId, updateId, { isTellingWanted });
    await release(servers);
    return readDeliveries(servers);
  };
}

/** The tests of a maker who thinks again. */
function defineSecondThoughtTests(databases: IStatusStoreDatabases): void {
  it('takes a notice back while nobody was told', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'ada');
    await addPerson(servers, 'ben');
    const id = await openIncident(servers, 'oops');
    const edit = createSwitch(servers, id, toId('oops1'));
    const all = ['oops1 to ada', 'oops1 to ben'];

    expect(await edit(false)).toEqual([]);
    expect(await edit(true)).toEqual(all);
    expect(await edit(false)).toEqual([]);
    expect(await readNotices(servers)).toEqual([]);
    expect(await edit(true)).toEqual(all);
  });

  it('tells the others too once somebody was told, and nobody twice', async () => {
    const servers = await openTellingServers(databases);
    const { database } = servers;
    await addPerson(servers, 'ada');
    await addPerson(servers, 'ben');
    const id = await openIncident(servers, 'oops');
    await release(servers);
    const edit = createSwitch(servers, id, toId('oops1'));
    const all = ['oops1 to ada', 'oops1 to ben'];
    const sql = "UPDATE delivery SET state = 'sent' WHERE subscriberId = 'ada'";
    await database.writeBatch([{ sql, values: [] }]);
    expect(await edit(false)).toEqual(all);
    expect(await edit(true)).toEqual(all);
    const isSent = { sql: "SELECT 1 FROM delivery WHERE state = 'sent'", values: [] };
    expect(await database.readAll(isSent)).toHaveLength(1);
  });

  it('forgets what was to be told of a deleted incident', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'ada');
    const id = await openIncident(servers, 'early');
    await release(servers);
    await addUpdate(servers, id, 'late');

    await servers.firstContent.incidents.delete(describeRequest('delete'), id);

    expect(await readNotices(servers)).toEqual([]);
    expect(await readDeliveries(servers)).toEqual([]);
  });

  it('does not tell of an update again that the lost server has told of', async () => {
    const servers = await openTellingServers(databases);
    await addPerson(servers, 'ada');
    const id = await openIncident(servers, 'told', { isTellingWanted: false });
    const sql = 'UPDATE incidentUpdate SET isTold = 1';
    await servers.first.outsideWrites.write([{ sql, values: [] }]);

    const edit = { isTellingWanted: true };
    const request = describeRequest('edit');
    await servers.firstContent.incidents.editUpdate(request, id, toId('told1'), edit);

    expect(await readNotices(servers)).toEqual([]);
  });
}

/**
 * The tests of who is told what (F50, design part 2 §10.3).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineTellingAudienceTests(databases: IStatusStoreDatabases): void {
  definePeopleTests(databases);
  defineSilenceTests(databases);
  defineNewestTests(databases);
  defineSecondThoughtTests(databases);
}
