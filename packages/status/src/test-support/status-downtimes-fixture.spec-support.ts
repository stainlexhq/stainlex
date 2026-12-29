import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import type { IDowntimeUpdateFields } from '../interfaces/i-downtime-update-fields.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import { startMs } from './status-store-fixture.spec-support.js';

/** @returns the moment some hours after the clocks' start. */
export function hour(number: number): number {
  return startMs + number * 3_600_000;
}

/** @returns a downtime from the second to the third hour, and parts of it replaced. */
export function describeDowntime(parts: Partial<IDowntimeOpening> = {}): IDowntimeOpening {
  const usual = { name: 'Database upgrade', message: 'We are doing planned work.' };
  return { ...usual, scheduledFor: hour(2), scheduledUntil: hour(3), ...parts };
}

/** @returns an update that moves a downtime to a state, and parts of it replaced. */
export function goTo(
  state: `${IncidentState}`,
  parts: IDowntimeUpdateFields = {},
): IDowntimeUpdateFields {
  return { state: state as IncidentState, message: 'Now.', ...parts };
}

/** Plans a downtime and gives its id. */
export async function planDowntime(
  { downtimes }: IStatusContentServices,
  parts: Partial<IDowntimeOpening> = {},
): Promise<string> {
  const request = describeRequest(`plan ${parts.name ?? ''}`);
  return (await downtimes.open(request, describeDowntime(parts))).target.id;
}

/** Reads a downtime that must be there. */
export async function requireDowntimeRead(
  { downtimes }: IStatusContentServices,
  id: string,
): Promise<IDowntime> {
  const downtime = await downtimes.read('page', id);
  if (downtime === null) throw new Error('the downtime is missing');
  return downtime;
}
