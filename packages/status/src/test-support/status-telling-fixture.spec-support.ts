import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import type { IIncidentUpdateFields } from '../interfaces/i-incident-update-fields.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { type IClockServers, openClockServers } from './status-clock-fixture.spec-support.js';
import { createComponents } from './status-components-fixture.spec-support.js';
import { describeOpening, say } from './status-incidents-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';

/** Two servers on a page with two components, of which people can be told. */
export interface ITellingServers extends IClockServers {
  /** A second component. */
  otherComponentId: string;
}

/** What a test says of a subscriber; what it leaves out is as for an ordinary one of the whole page. */
export interface ITestPerson {
  state?: string | undefined;
  channel?: string;
  /** What they chose; the whole page without it. */
  componentIds?: readonly string[] | undefined;
  /** Whether they have the whole page too. */
  isWholePage?: boolean;
}

/** A notice, as a test looks at it. */
export interface ITestNotice {
  occasion: string;
  isByPerson: number;
  fannedOutAt: number | null;
  finishedAt: number | null;
  countsJson: string | null;
}

/** One minute. */
export const minuteMs = 60_000;

/** Opens the servers. */
export async function openTellingServers(
  databases: IStatusStoreDatabases,
): Promise<ITellingServers> {
  const servers = await openClockServers(databases);
  const [otherComponentId = ''] = await createComponents(servers.firstContent, 'Web');
  return { ...servers, otherComponentId };
}

/** Adds a subscriber. */
export async function addPerson(
  { first }: Pick<ITellingServers, 'first'>,
  id: string,
  person: ITestPerson = {},
): Promise<void> {
  const { state = 'active', channel = 'email', componentIds = [] } = person;
  const { isWholePage = componentIds.length === 0 } = person;
  await first.outsideWrites.write([
    {
      sql: `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
  VALUES (?1, 'page', ?2, ?1 || '@example.com', 'hash of ' || ?1, ?3, ?4, ?1, ?5, '{}')`,
      values: [id, channel, state, Number(isWholePage), startMs],
    },
    {
      sql: 'INSERT INTO subscriberComponent (subscriberId, componentId) SELECT ?1, value FROM json_each(?2)',
      values: [id, JSON.stringify(componentIds)],
    },
  ]);
}

/** Notes that the address of somebody must get nothing. */
export async function suppress(
  { first }: Pick<ITellingServers, 'first'>,
  personId: string,
): Promise<void> {
  await first.outsideWrites.write([
    {
      sql: "INSERT INTO suppression (addressHash, at, reason) VALUES ('hash of ' || ?1, 0, 'left')",
      values: [personId],
    },
  ]);
}

/** Notes that readers see the page as it is now. */
export async function publishAll(database: IStatusDatabase): Promise<void> {
  await database.writeBatch([
    {
      sql: `INSERT INTO publication (pageId, publisherId, publishedRevision) SELECT id, 'test', revision FROM page WHERE true
  ON CONFLICT (pageId) DO UPDATE SET publishedRevision = excluded.publishedRevision`,
      values: [],
    },
  ]);
}

/** @returns a request of a maker. */
export function requestOf(kind: ChangeActorKind, id: string): IContentRequest {
  return { change: { id, pageId: 'page', actor: { kind, id: null } }, seenRevision: null };
}

/** @returns an id with a readable beginning. */
export function toId(name: string): string {
  return name.padEnd(12, 'z');
}

/** Opens an incident about the first component. */
export async function openIncident(
  { firstContent, componentId }: ITellingServers,
  name: string,
  parts: Partial<IIncidentOpening> = {},
  maker = ChangeActorKind.member,
): Promise<string> {
  const id = toId(name);
  const ids = { id, updateId: toId(`${name}1`), components: [say(componentId, 'major_outage')] };
  const opening = describeOpening('investigating', { ...ids, ...parts });
  await firstContent.incidents.open(requestOf(maker, `open ${name}`), opening);
  return id;
}

/** What a test says in an update, and who makes it; a person without it. */
export interface ITestUpdateFields extends IIncidentUpdateFields {
  maker?: ChangeActorKind;
}

/** Adds an update to an incident. */
export async function addUpdate(
  { secondContent }: ITellingServers,
  incidentId: string,
  update: string,
  { maker = ChangeActorKind.member, ...fields }: ITestUpdateFields = {},
): Promise<void> {
  const said = { message: 'More is known.', ...fields, updateId: toId(update) };
  await secondContent.incidents.update(requestOf(maker, `add ${update}`), incidentId, said);
}

/** Reads who is to be told of what, as `update to person`. */
export async function readDeliveries({ first }: Pick<ITellingServers, 'first'>): Promise<string[]> {
  const rows = await first.reader.readAll<{ line: string }>({
    sql: `SELECT rtrim(occasion, 'z') || ' to ' || subscriberId AS line
  FROM delivery JOIN notice ON notice.id = noticeId ORDER BY 1`,
    values: [],
  });
  return rows.map(({ line }) => line);
}

/** Reads the notices, the oldest first. */
export function readNotices({ first }: Pick<ITellingServers, 'first'>): Promise<ITestNotice[]> {
  return first.reader.readAll<ITestNotice>({
    sql: `SELECT rtrim(occasion, 'z') AS occasion, isByPerson, fannedOutAt, finishedAt, countsJson
  FROM notice ORDER BY rowid`,
    values: [],
  });
}
