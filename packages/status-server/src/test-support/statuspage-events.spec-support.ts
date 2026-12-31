import type { IStatuspageComponent } from '../interfaces/i-statuspage-component.js';
import type {
  IStatuspageIncident,
  IStatuspageIncidentUpdate,
} from '../interfaces/i-statuspage-incident.js';
import { type IStandInAccount, readRecordedAccount } from './statuspage-stand-in.spec-support.js';

/** What an update changed: a component, its old status and its new one. */
export type StatusChange = readonly [componentId: string, before: string, after: string];

/** Parts of an incident or a maintenance; its updates the newest first, as Statuspage gives them. */
export interface IEventParts extends Partial<Omit<IStatuspageIncident, 'incident_updates'>> {
  id: string;
  /** The state and the time of each update, with what it changed; the oldest first. */
  said?: ReadonlyArray<readonly [status: string, at: string, ...changes: StatusChange[]]>;
}

/** @returns a component of an account. */
export function findComponent({ components }: IStandInAccount, id: string): IStatuspageComponent {
  const component = components.find((one) => one.id === id);
  if (component === undefined) throw new Error(`The account has no ${id}.`);
  return component;
}

/** @returns an incident or a maintenance of an account. */
export function findEvent({ incidents }: IStandInAccount, id: string): IStatuspageIncident {
  const incident = incidents.find((one) => one.id === id);
  if (incident === undefined) throw new Error(`The account has no ${id}.`);
  return incident;
}

/** @returns an incident like a recorded one, with other parts. */
export function describeEvent({ said, ...parts }: IEventParts): IStatuspageIncident {
  const model = findEvent(readRecordedAccount(), 'incident0002');
  const [update] = model.incident_updates;
  if (update === undefined) throw new Error('The recorded incident has no update.');
  const updates = said?.map(([status, at, ...changes], place): IStatuspageIncidentUpdate => ({
    ...{ ...update, id: `${parts.id}u${String(place)}`, incident_id: parts.id, status },
    ...{ body: `Said ${status}.`, created_at: at, updated_at: at, display_at: at },
    affected_components: changes.map(([code, old_status, new_status]) => ({
      ...{ code, name: code, old_status, new_status },
    })),
  }));
  return {
    ...{ ...model, components: [], resolved_at: null, impact: 'none' },
    ...{ created_at: said?.[0]?.[1] ?? model.created_at },
    ...(updates === undefined ? {} : { incident_updates: updates.toReversed() }),
    ...parts,
  };
}

/**
 * Makes the recorded account one with other incidents.
 *
 * @param statuses - what components have now, by their ids.
 * @param events - the incidents and maintenances; each names the components of its updates.
 */
export function readAccountWith(
  statuses: Readonly<Record<string, string>>,
  events: readonly IEventParts[],
): IStandInAccount {
  const account = readRecordedAccount();
  account.components = account.components.map((one) => ({
    ...one,
    status: statuses[one.id] ?? 'operational',
  }));
  account.incidents = events.map((event) => {
    const namedIds = new Set(
      event.said?.flatMap(([, , ...changes]) => changes.map(([componentId]) => componentId)),
    );
    const components = [...namedIds].map((id) => findComponent(account, id));
    return describeEvent({ components, ...event });
  });
  return account;
}
