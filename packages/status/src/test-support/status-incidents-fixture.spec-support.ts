import { expect } from 'vitest';

import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { describeRequest, type IShownSpan } from './status-components-fixture.spec-support.js';
import { startMs } from './status-store-fixture.spec-support.js';

/** What the tests read of a refusal. */
interface IRefusal {
  refusal?: string;
  code: string;
}

/** A number a query gives. */
interface ICountRow {
  count: number;
}

/** @returns a request of one kind of maker, who looked at nothing. */
export function requestAs(kind: `${ChangeActorKind}`, id: string): IContentRequest {
  const { change, seenRevision } = describeRequest(id);
  return {
    change: { ...change, actor: { kind: kind as ChangeActorKind, id: null } },
    seenRevision,
  };
}

/** @returns an opening with a title and a text, and parts of it replaced. */
export function describeOpening(
  state: `${IncidentState}`,
  parts: Partial<IIncidentOpening> = {},
): IIncidentOpening {
  const usual = { name: 'Payments fail', message: 'We are looking.' };
  return { state: state as IncidentState, ...usual, ...parts };
}

/** @returns what an incident says of one component. */
export function say(id: string, status: `${ComponentStatus}`): IClaimedStatus {
  return { id, status: status as ComponentStatus };
}

/** Reads an incident that must be there. */
export async function requireRead(
  { incidents }: IStatusContentServices,
  id: string,
): Promise<IIncident> {
  const incident = await incidents.read('page', id);
  if (incident === null) throw new Error('the incident is missing');
  return incident;
}

/** Counts the rows of a table that meet a condition. */
export async function countRows(
  { reader }: IStatusStore,
  table: string,
  condition: string,
): Promise<number> {
  const [row] = await reader.readAll<ICountRow>({
    sql: `SELECT COUNT(*) AS count FROM ${table} WHERE ${condition}`,
    values: [],
  });
  return row?.count ?? 0;
}

/**
 * Checks that each attempt is refused, and for its own reason.
 *
 * @param attempts - for each attempt, the refusal, or the exception's code when it has none.
 */
export async function expectRefused(
  attempts: ReadonlyArray<readonly [string, Promise<unknown>]>,
): Promise<void> {
  const results = await Promise.allSettled(attempts.map(([, attempt]) => attempt));
  const reasons = results.map((result) => {
    if (result.status === 'fulfilled') return 'made';
    const { refusal, code } = result.reason as IRefusal;
    return refusal ?? code;
  });
  expect(reasons).toEqual(attempts.map(([reason]) => reason));
}

/** @returns the moment some hours after the clocks' start. */
export function hour(number: number): number {
  return startMs + number * 3_600_000;
}

/** @returns a span from one hour to another. */
export function span(status: `${ComponentStatus}`, from: number, to: number | null): IShownSpan {
  return {
    status: status as ComponentStatus,
    startedAt: hour(from),
    endedAt: to === null ? null : hour(to),
  };
}
