import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { toNoticeClosing } from '../services/notice-closing.function.js';
import { buildClockwork } from './status-clock-fixture.spec-support.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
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
} from './status-telling-fixture.spec-support.js';

/** Lets go what may go at a time after the start, and gives who is to be told. */
async function releaseAt(servers: ITellingServers, afterMs: number): Promise<string[]> {
  servers.firstClock.nowMs = startMs + afterMs;
  await servers.firstClockwork.noticeRelease.releaseDue('page');
  return readDeliveries(servers);
}

/** Opens servers with one subscriber. */
async function openWithPerson(databases: IStatusStoreDatabases): Promise<ITellingServers> {
  const servers = await openTellingServers(databases);
  await addPerson(servers, 'ada');
  return servers;
}

/** The tests of what waits for the page and for the catch-up. */
function defineWaitingTests(databases: IStatusStoreDatabases): void {
  it('waits for the page, but two minutes at most', async () => {
    const servers = await openWithPerson(databases);
    await publishAll(servers.database);
    await openIncident(servers, 'first');
    expect(await releaseAt(servers, minuteMs)).toEqual([]);
    await publishAll(servers.database);
    expect(await releaseAt(servers, minuteMs)).toEqual(['first1 to ada']);

    await openIncident(servers, 'second');
    expect(await releaseAt(servers, 3 * minuteMs - 1)).toEqual(['first1 to ada']);
    expect(await releaseAt(servers, 3 * minuteMs)).toEqual(['first1 to ada', 'second1 to ada']);
  });

  it('holds what the clock started until the catch-up', async () => {
    const servers = await openWithPerson(databases);
    const { componentId, database, firstClock, firstClockwork, firstContent, gate } = servers;
    await firstContent.downtimes.open(describeRequest('plan'), {
      ...{ scheduledFor: startMs + minuteMs, scheduledUntil: startMs + 90 * minuteMs },
      ...{ name: 'Upgrade', message: 'Planned.', isTellingWanted: false },
      componentIds: [componentId],
    });
    firstClock.nowMs = startMs + minuteMs;
    await firstClockwork.timeSteps.takeDueSteps('page');
    await openIncident(servers, 'checks', {}, ChangeActorKind.monitor);
    await openIncident(servers, 'person');
    await publishAll(database);

    gate.isOpen = false;
    expect(await releaseAt(servers, 30 * minuteMs)).toEqual(['person1 to ada']);
    gate.isOpen = true;
    expect(await releaseAt(servers, 30 * minuteMs)).toHaveLength(3);
    expect((await readNotices(servers)).map(({ isByPerson }) => isByPerson)).toEqual([0, 0, 1]);
  });

  it('holds what was written before a restart until the catch-up', async () => {
    const servers = await openWithPerson(databases);
    const { database, firstClock, gate } = servers;
    await openIncident(servers, 'early');
    await publishAll(database);
    gate.isOpen = false;
    firstClock.nowMs += 1;
    const { noticeRelease } = buildClockwork(database, firstClock, gate);

    firstClock.nowMs += 5 * minuteMs;
    await noticeRelease.releaseDue('page');
    expect(await readDeliveries(servers)).toEqual([]);

    gate.isOpen = true;
    await noticeRelease.releaseDue('page');
    expect(await readDeliveries(servers)).toEqual(['early1 to ada']);
  });
}

/** Tells one of two people of an incident, and leaves a second incident that nobody was told of. Gives the first one's id. */
async function tellHalf(servers: ITellingServers): Promise<string> {
  const { database } = servers;
  await addPerson(servers, 'ben');
  const id = await openIncident(servers, 'old');
  await publishAll(database);
  await releaseAt(servers, 0);
  const sent = "UPDATE delivery SET state = 'sent' WHERE subscriberId = 'ben'";
  await database.writeBatch([{ sql: sent, values: [] }]);
  await openIncident(servers, 'later');
  return id;
}

/** The tests of a database that is not the newest. */
function defineOldDatabaseTests(databases: IStatusStoreDatabases): void {
  it('tells nobody from a page that waits for its owner, or that is behind the public one', async () => {
    const servers = await openWithPerson(databases);
    await openIncident(servers, 'held');
    await publishAll(servers.database);
    for (const column of ['restoredAt', 'behindSince']) {
      const set = (value: string): Promise<number[]> =>
        servers.database.writeBatch([
          { sql: `UPDATE publication SET ${column} = ${value}`, values: [] },
        ]);
      await set('1');
      expect(await releaseAt(servers, 9 * minuteMs), column).toEqual([]);
      await set('NULL');
    }
    expect(await releaseAt(servers, 9 * minuteMs)).toEqual(['held1 to ada']);
  });

  it('ends what a restored database still wanted to tell, and tells what comes after', async () => {
    const servers = await openWithPerson(databases);
    const { database, first } = servers;
    const id = await tellHalf(servers);

    await first.outsideWrites.write(toNoticeClosing(startMs + 1));

    const isUnsent = "SELECT 1 FROM delivery WHERE state IN ('waiting', 'sending')";
    expect(await first.reader.readAll({ sql: isUnsent, values: [] })).toEqual([]);
    expect(await readNotices(servers)).toMatchObject([
      { occasion: 'old1', finishedAt: startMs + 1, countsJson: '{"dropped":1,"sent":1}' },
      { occasion: 'later1', fannedOutAt: startMs + 1, finishedAt: startMs + 1, countsJson: '{}' },
    ]);

    await addUpdate(servers, id, 'new');
    await publishAll(database);
    const all = ['new to ada', 'new to ben', 'old1 to ada', 'old1 to ben'];
    expect(await releaseAt(servers, 2)).toEqual(all);
  });
}

/**
 * The tests of when people are told (F50, design part 2 §10.2).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineTellingReleaseTests(databases: IStatusStoreDatabases): void {
  defineWaitingTests(databases);
  defineOldDatabaseTests(databases);
}
