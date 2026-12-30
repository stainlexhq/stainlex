import { ComponentStatus } from '../enums/component-status.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyRequest } from '../interfaces/i-emergency-request.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { IntakeWorld } from './emergency-intake-world.spec-support.js';

/** One minute. */
export const minuteMs = 60_000;

/** Opens a new database without a table; the spec closes and deletes it. */
export type OpenDatabase = () => Promise<IStatusDatabase>;

/** Asks for a new incident on the webhooks. */
export const openRequest: IEmergencyRequest = {
  incidentId: null,
  change: {
    action: EmergencyAction.openIncident,
    fields: {
      ...{ name: 'Webhooks fail', state: IncidentState.investigating, message: 'We are looking.' },
      components: [{ id: 'webhooks0001', status: ComponentStatus.majorOutage }],
    },
  },
};

/** @returns the request that says something about an incident, or ends it. */
export function say(incidentId: string | null, message: string, isEnd = false): IEmergencyRequest {
  const { addUpdate, resolve } = EmergencyAction;
  return { incidentId, change: { action: isEnd ? resolve : addUpdate, fields: { message } } };
}

/** @returns the request that sets a component by hand. */
export function setComponent(status: ComponentStatus): IEmergencyRequest {
  const fields = { componentId: 'paymentsapi1', status };
  return { incidentId: null, change: { action: EmergencyAction.setComponent, fields } };
}

/** Reads one incident of the live page. */
export async function readEvent(world: IntakeWorld, id: string | null): Promise<ISiteEvent> {
  const event = (await world.readModel()).events.find((one) => one.id === id);
  if (event === undefined) throw new Error(`The page has no ${String(id)}.`);
  return event;
}

/** @returns a file as another person would have written it: with another id, and later or earlier. */
export function copyFile(file: EmergencyFile, id: string, laterMs: number): EmergencyFile {
  return { ...file, id, at: new Date(Date.parse(file.at) + laterMs).toISOString() };
}
