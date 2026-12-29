import type { EventKind, ISiteEvent } from '@stainlex/status';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';

/**
 * Finds the incident or the downtime a command is about.
 *
 * @param typed - its id, or the address of its page; `undefined` when nothing was typed, which means the only open one.
 * @param kind - which of the two it is.
 * @param events - the events of the page.
 * @returns the event.
 * @throws {StatusCommandRefusedException} when it is not there, or none was named and several are open: with those open now.
 */
export function findStatusEvent(
  typed: string | undefined,
  kind: EventKind,
  events: readonly ISiteEvent[],
): ISiteEvent {
  const ofKind = events.filter((event) => event.kind === kind);
  const open = ofKind.filter(({ resolvedAtMs }) => resolvedAtMs === null);
  const id = typed?.split('/').at(-1);
  const [only, ...others] =
    typed === undefined ? open : ofKind.filter((event) => event.id === id);
  if (only !== undefined && others.length === 0) return only;
  const { kinds, refusals } = statusCommandWords;
  const names = open.map((event) => `${event.id} (${event.name})`).join(', ');
  const state = open.length === 0 ? refusals.noneOpen : refusals.eventsOpen(names);
  throw new StatusCommandRefusedException(
    typed === undefined
      ? refusals.eventNotNamed(kinds[kind], state)
      : refusals.eventUnknown(typed, kinds[kind], state),
  );
}
