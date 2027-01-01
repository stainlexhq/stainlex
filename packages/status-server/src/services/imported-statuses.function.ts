import {
  ComponentStatus,
  componentStatusesFromWorst,
  IncidentState,
  type ImportedUpdate,
} from '@stainlex/status';

import type { IStatuspageIncident } from '../interfaces/i-statuspage-incident.js';
import { toImportedStatus } from './imported-event-parts.function.js';

/** What an update says of one component. */
type SaidStatus = ImportedUpdate['components'][number];

const { operational, underMaintenance } = ComponentStatus;

/**
 * Adds to the updates of an incident what they say of its components (F50, design part 3 §13).
 *
 * @remarks
 * Statuspage has one status for a component, whoever set it, and names it in each incident. Here each incident says its own, and
 * readers see the worst. So:
 *
 * - An incident says what its updates said. "Under maintenance" is the word of a maintenance alone, or else of nobody.
 * - Of an open one the last word is never worse than the component is now: somebody has set it by hand since.
 * - When the component is worse than all open incidents say, those that name it say so too, or the page would be green.
 * - One that was over when it was typed in says nothing: at Statuspage it takes nothing off the uptime.
 *
 * @param incident - the incident at Statuspage.
 * @param updates - its updates, in the order of their times.
 * @param explainedIds - the components whose status is the last word of an open incident.
 * @returns the updates.
 */
export function withStatuses(
  incident: IStatuspageIncident,
  updates: readonly ImportedUpdate[],
  explainedIds: ReadonlySet<string>,
): ImportedUpdate[] {
  const isPast = updates.every(({ state }) => state === IncidentState.resolved);
  const said = listSaid(incident);
  const spoken = updates.map((update) => ({
    ...update,
    components: (said.get(update.id) ?? []).map((one) => (isPast ? toNothingSaid(one.id) : one)),
  }));
  const [first] = spoken;
  const last = spoken.at(-1);
  if (first === undefined || last === undefined) return [];
  // What only stands beside it is still one of its components.
  first.components = [...first.components, ...listUnspoken(incident, spoken, isPast)];
  if (last.state !== IncidentState.resolved) {
    last.components = toLastWords(incident, spoken, explainedIds);
  }
  return spoken;
}

/** @returns what each update says, by its id. */
function listSaid({ incident_updates }: IStatuspageIncident): ReadonlyMap<string, SaidStatus[]> {
  return new Map(
    incident_updates.map(({ affected_components: changes, id }) => [
      id,
      (changes ?? []).map(({ code, new_status, old_status }) => ({
        id: code,
        oldStatus: toOwnStatus(old_status),
        newStatus: toOwnStatus(new_status),
        isSaid: true,
      })),
    ]),
  );
}

/** @returns the components of an incident of which no update that counts says anything. The one that resolves it does not count. */
function listUnspoken(
  { components }: IStatuspageIncident,
  updates: readonly ImportedUpdate[],
  isPast: boolean,
): SaidStatus[] {
  const spokenIds = new Set(
    updates
      .filter(({ state }) => isPast || state !== IncidentState.resolved)
      .flatMap((update) => update.components.map(({ id }) => id)),
  );
  return components.filter(({ id }) => !spokenIds.has(id)).map(({ id }) => toNothingSaid(id));
}

/** @returns that a component works, as far as this incident is concerned. */
function toNothingSaid(id: string): SaidStatus {
  return { id, oldStatus: operational, newStatus: operational, isSaid: true };
}

/** @returns a status as an incident may say it. */
function toOwnStatus(name: string): ComponentStatus {
  const status = toImportedStatus(name);
  return status === underMaintenance ? operational : status;
}

/** @returns what the last update of an open incident says, so that the page shows what Statuspage shows. */
function toLastWords(
  { components }: IStatuspageIncident,
  updates: readonly ImportedUpdate[],
  explainedIds: ReadonlySet<string>,
): SaidStatus[] {
  const words = new Map(
    updates.flatMap((update) => update.components.map(({ id, newStatus }) => [id, newStatus])),
  );
  const corrections = components.flatMap(({ id, status }): SaidStatus[] => {
    const present = toOwnStatus(status);
    const word = words.get(id) ?? operational;
    const isTooGood = isWorse(present, word) && !explainedIds.has(id);
    if (!isTooGood && !isWorse(word, present)) return [];
    return [{ id, oldStatus: word, newStatus: present, isSaid: true }];
  });
  const correctedIds = new Set(corrections.map(({ id }) => id));
  const kept = updates.at(-1)?.components.filter(({ id }) => !correctedIds.has(id)) ?? [];
  return [...kept, ...corrections];
}

function isWorse(status: ComponentStatus, other: ComponentStatus): boolean {
  return componentStatusesFromWorst.indexOf(status) < componentStatusesFromWorst.indexOf(other);
}
