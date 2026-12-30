import { describe, expect, it } from 'vitest';

import { toSubscriberDeletion } from '../services/subscriber-deletion.function.js';
import { createStatusContentServices } from '../status-content.module.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import { describeOpening } from './status-incidents-fixture.spec-support.js';
import {
  CountingRandom,
  type IStatusStoreDatabases,
  type ITwoServers,
  openTwoServers,
  readEverything,
  startMs,
} from './status-store-fixture.spec-support.js';

/** The ids that are left in each table that knows of a subscriber or of a notice. */
const listLeft = `SELECT 'subscriber' AS name, group_concat(id) AS ids FROM (SELECT id FROM subscriber ORDER BY id)
  UNION ALL SELECT 'component', group_concat(subscriberId) FROM (SELECT subscriberId FROM subscriberComponent ORDER BY 1)
  UNION ALL SELECT 'notice', group_concat(id) FROM (SELECT id FROM notice ORDER BY id)
  UNION ALL SELECT 'delivery', group_concat(line)
    FROM (SELECT noticeId || ' to ' || subscriberId AS line FROM delivery ORDER BY 1)`;

/** @returns the ids that are left, by table. */
async function readLeft({ first }: ITwoServers): Promise<Record<string, string | null>> {
  const rows = await first.reader.readAll<{ name: string; ids: string | null }>({
    sql: listLeft,
    values: [],
  });
  return Object.fromEntries(rows.map(({ name, ids }) => [name, ids]));
}

/** Signs up two people for one component, and tells both of two incidents and each of their own subscription. */
async function fillQueue({ first }: ITwoServers, incidentIds: readonly string[]): Promise<void> {
  const people = ['ada', 'ben'];
  const notices = [
    ...incidentIds.map((id, place) => [`news${String(place)}`, 'incident', id]),
    ...people.map((id) => [`confirm-${id}`, 'subscriber', id]),
  ];
  await first.outsideWrites.write([
    ...people.map((id) => ({
      sql: `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
  VALUES (?1, 'page', 'email', ?1 || '@example.com', ?1, 'active', 0, ?1, ?2, '{}')`,
      values: [id, startMs],
    })),
    {
      sql: "INSERT INTO subscriberComponent (subscriberId, componentId) SELECT id, 'api' FROM subscriber",
      values: [],
    },
    ...notices.map((values) => ({
      sql: `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
  VALUES (?1, 'page', ?2, ?3, 'update', ?1, 1, '{}', 0)`,
      values,
    })),
    {
      sql: `INSERT INTO delivery (noticeId, subscriberId, state, dueAt)
  SELECT notice.id, subscriber.id, 'waiting', 0 FROM notice JOIN subscriber
  WHERE subjectKind = 'incident' OR subjectId = subscriber.id`,
      values: [],
    },
  ]);
}

/** Opens a page with one component. */
async function openPage(databases: IStatusStoreDatabases): Promise<ITwoServers> {
  const servers = await openTwoServers(databases);
  await servers.database.writeBatch([
    {
      sql: "INSERT INTO component (id, pageId, name, position, createdAt, updatedAt) VALUES ('api', 'page', 'API', 1, 0, 0)",
      values: [],
    },
  ]);
  return servers;
}

/**
 * What goes with a subscriber and with an incident (F50, appendix §A): the subject of a notice has no key in the database.
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusNoticesContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`notices go with their subject on ${adapterName} (F50, task 1785)`, () => {
    it('deletes a subscriber with every delivery', async () => {
      const servers = await openPage(databases);
      await fillQueue(servers, ['outage']);
      const before = await readEverything(servers.first);

      await servers.first.outsideWrites.write(
        toSubscriberDeletion({
          sql: 'SELECT id FROM subscriber WHERE linkToken = ?1',
          values: ['ada'],
        }),
      );

      expect(await readLeft(servers)).toEqual({
        ...{ subscriber: 'ben', component: 'ben', notice: 'confirm-ben,news0' },
        delivery: 'confirm-ben to ben,news0 to ben',
      });
      expect((await readEverything(servers.first)).get('change')).toEqual(before.get('change'));
    });

    it('deletes an incident with its notices', async () => {
      const servers = await openPage(databases);
      const parts = { clock: servers.firstClock, random: new CountingRandom(7) };
      const { incidents } = createStatusContentServices(servers.first, parts);
      const { id } = (await incidents.open(describeRequest('i1'), describeOpening('investigating')))
        .target;
      await fillQueue(servers, [id, 'slowness']);

      await incidents.delete(describeRequest('i2'), id);

      expect(await readLeft(servers)).toEqual({
        ...{ subscriber: 'ada,ben', component: 'ada,ben' },
        notice: 'confirm-ada,confirm-ben,news1',
        delivery: 'confirm-ada to ada,confirm-ben to ben,news1 to ada,news1 to ben',
      });
    });
  });
}
