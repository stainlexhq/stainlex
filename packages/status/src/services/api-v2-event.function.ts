import { pageWords } from '../constants/page-words.constant.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ApiV2EventStatus } from '../interfaces/i-api-v2-event.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';

/**
 * Names a state for a tool that knows Statuspage's, in the `/api/v2` files and in the API alike. Statuspage has none for
 * "cancelled" (F50, design part 2 §8.3), so it is "completed".
 *
 * @param state - the state.
 * @returns its name there.
 */
export function toApiV2Status(state: PublicEventState): ApiV2EventStatus {
  return state === PublicEventState.cancelled ? PublicEventState.completed : state;
}

/**
 * Writes the text of an update for such a tool.
 *
 * @param update - its state and its text.
 * @returns the text. One that cancels says so first, because its state no longer does. The usual text of a cancelled downtime is
 *   that sentence already, and so may be the beginning of a text somebody wrote.
 */
export function toApiV2Body({ state, text }: Pick<ISiteEventUpdate, 'state' | 'text'>): string {
  if (state !== PublicEventState.cancelled) return text;
  const { maintenanceCancelled } = pageWords.events;
  const said = text.trim();
  if (said.startsWith(maintenanceCancelled)) return text;
  return said === '' ? maintenanceCancelled : `${maintenanceCancelled}\n\n${text}`;
}

/**
 * Names a component in what an update changed. UNCONFIRMED: the ` - ` between the group's name and its own (raw 15 §9.2).
 *
 * @param name - its name.
 * @param groupName - the name of its group, if it is in one.
 * @returns both names.
 */
export function toApiV2PartName(name: string, groupName: string | undefined): string {
  return groupName === undefined ? name : `${groupName} - ${name}`;
}
