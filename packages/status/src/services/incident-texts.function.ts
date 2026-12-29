import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IIncidentChange } from '../interfaces/i-incident-change.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import { toChangeTexts } from './change-texts.function.js';

/**
 * Turns what a maker says of an incident into the texts the change log keeps (F50, design part 1 §4.2).
 *
 * @param fields - what was said.
 * @returns a text for each field that was set: a component as `id=status`, and a time as in `2026-12-29T00:00:00.000Z`.
 */
export function toIncidentTexts({
  components,
  startedAt,
  displayAt,
  ...others
}: Partial<IIncidentOpening & IIncidentChange>): IChangeText[] {
  return toChangeTexts({
    ...others,
    components: components?.map(({ id, status }) => `${id}=${status}`),
    startedAt: toTimeText(startedAt),
    displayAt: toTimeText(displayAt),
  });
}

/** @returns a time as text a person can read. */
export function toTimeText(timeMs: number | undefined): string | undefined {
  return timeMs === undefined ? undefined : new Date(timeMs).toISOString();
}
