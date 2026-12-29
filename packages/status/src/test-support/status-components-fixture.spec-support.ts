import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IComponent } from '../interfaces/i-component.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { ComponentStatusService } from '../services/component-status.service.js';
import { createStatusContentServices } from '../status-content.module.js';
import {
  CountingRandom,
  describeChange,
  type IStatusStoreDatabases,
  type ITwoServers,
  openTwoServers,
} from './status-store-fixture.spec-support.js';

/** Two servers on a page without components, with the services that change it. */
export interface IComponentServers extends ITwoServers {
  /** The first server's services. */
  firstContent: IStatusContentServices;
  /** The second server's services. */
  secondContent: IStatusContentServices;
}

/** What a component showed, from when to when, in milliseconds since 1970. */
export interface IShownSpan {
  status: ComponentStatus;
  startedAt: number;
  endedAt: number | null;
}

/** The ids of the spans that {@link writeIncident} makes; shared, so that no two are the same. */
const spanRandom = new CountingRandom(99);

/** Opens two servers on a page with the incidents `outage` and `slowness`, which claim nothing yet. */
export async function openComponentServers(
  databases: IStatusStoreDatabases,
): Promise<IComponentServers> {
  const servers = await openTwoServers(databases);
  const { first, second, firstClock, secondClock } = servers;
  const random = new CountingRandom(7);
  return {
    ...servers,
    firstContent: createStatusContentServices(first, { clock: firstClock, random }),
    secondContent: createStatusContentServices(second, { clock: secondClock, random }),
  };
}

/** @returns a request of the member `anna`. */
export function describeRequest(id: string, seenRevision: number | null = null): IContentRequest {
  return {
    change: { id, pageId: 'page', actor: { kind: ChangeActorKind.member, id: 'anna' } },
    seenRevision,
  };
}

/** Makes one component for each name and gives their ids. */
export async function createComponents(
  { components }: IStatusContentServices,
  ...names: string[]
): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) {
    const record = await components.create(describeRequest(`create ${name}`), { name });
    ids.push(record.target.id);
  }
  return ids;
}

/**
 * Changes an incident the way its service will (task 1725): its own statements first, then those that keep the spans.
 *
 * @param store - the server's store.
 * @param changeId - the change's id.
 * @param statements - what the incident's service would write.
 */
export function writeIncident(
  store: IStatusStore,
  changeId: string,
  statements: readonly IStatusStatement[],
): Promise<IChangeRecord> {
  const statuses = new ComponentStatusService(spanRandom);
  return store.contentWrites.write({
    change: describeChange(changeId, {
      action: 'changeIncident',
      target: { kind: ChangeTargetKind.incident, id: 'any' },
    }),
    seenRevision: null,
    plan: ({ atMs }) =>
      Promise.resolve({
        statements: [...statements, ...statuses.toSpanStatements('page', atMs)],
        replacedTexts: [],
      }),
  });
}

/** @returns the statement that makes an incident or a downtime claim a status for a component. */
export function claim(
  incidentId: string,
  componentId: string,
  status: ComponentStatus,
): IStatusStatement {
  return {
    sql: `INSERT INTO incidentComponent (incidentId, componentId, status) VALUES (?1, ?2, ?3)
  ON CONFLICT (incidentId, componentId) DO UPDATE SET status = excluded.status`,
    values: [incidentId, componentId, status],
  };
}

/** @returns the statement that moves an incident or a downtime to a state. */
export function moveTo(incidentId: string, state: string): IStatusStatement {
  return { sql: 'UPDATE incident SET state = ?2 WHERE id = ?1', values: [incidentId, state] };
}

/** @returns the statement that opens an incident or a downtime. */
export function openEvent(
  id: string,
  kind: 'incident' | 'maintenance',
  state: string,
): IStatusStatement {
  return {
    sql: `INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt)
  VALUES (?1, 'page', ?2, ?3, '', 'none', 'person', 0, 0, 0)`,
    values: [id, kind, state],
  };
}

/** Reads what a component showed over time, oldest first. */
export function readSpans({ reader }: IStatusStore, componentId: string): Promise<IShownSpan[]> {
  return reader.readAll<IShownSpan>({
    sql: `SELECT status, startedAt, endedAt FROM componentStatusSpan WHERE componentId = ?1
  ORDER BY startedAt, endedAt IS NULL, endedAt`,
    values: [componentId],
  });
}

/** Reads one component, archived or not. */
export async function readComponent(
  { components }: IStatusContentServices,
  componentId: string,
): Promise<IComponent> {
  const all = await components.listWithArchived('page');
  const component = all.find(({ id }) => id === componentId);
  if (component === undefined) throw new Error('the component is missing');
  return component;
}
