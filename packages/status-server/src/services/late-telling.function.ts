import { type IIncident, type IIncidentUpdate, IncidentState } from '@stainlex/status';

import { tellWords } from '../browser/tell-words.js';
import type { IToldNotice } from '../interfaces/i-told-notice.js';

const { counts: countWords, late: words } = tellWords;

/** The states after which nothing from before is news. */
const finalStates: readonly IncidentState[] = [
  IncidentState.resolved,
  IncidentState.completed,
  IncidentState.cancelled,
];

/** @returns whether an update comes after another on the page. */
function isNewer(update: IIncidentUpdate, { displayAt, createdAt }: IIncidentUpdate): boolean {
  return update.displayAt === displayAt
    ? update.createdAt > createdAt
    : update.displayAt > displayAt;
}

/**
 * Says why nobody is told of an update that is on the page already, whatever somebody chooses now (F50, design part 2 §10.3).
 *
 * @param event - the incident or the downtime.
 * @param update - the update.
 * @param told - what people were told of it so far.
 * @returns the reason; `null` when people can still be told.
 */
export function findTellingHindrance(
  { state, updates }: Pick<IIncident, 'state' | 'updates'>,
  update: IIncidentUpdate,
  told: readonly IToldNotice[],
): string | null {
  const released = new Map(
    told.filter(({ isReleased }) => isReleased).map((notice) => [notice.occasion, notice]),
  );
  const own = released.get(update.id);
  if (own !== undefined && !own.isOvertaken) {
    return Object.keys(own.counts).length === 0 ? countWords.noFollowers : words.told;
  }
  if (updates.some((other) => released.has(other.id) && isNewer(other, update))) return words.newer;
  return finalStates.includes(state) && !finalStates.includes(update.state) ? words.over : null;
}
