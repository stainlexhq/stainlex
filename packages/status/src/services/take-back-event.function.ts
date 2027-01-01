import { silentTelling } from '../constants/silent-telling.constant.js';
import type { IDowntimeSteps } from '../interfaces/i-downtime-steps.js';
import type { IDowntimeWindow } from '../interfaces/i-downtime-window.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import { type EventRecord, isDowntimeRecord, toEventRecord } from './site-event-record.function.js';

/**
 * Puts what the public page says of an incident or a downtime into what a restored database knows of it (F50, design part 3
 * §16.2).
 *
 * @remarks
 * Whichever was changed last is right about everything that is public, or the page whatever the times say. What the team kept for itself is only in the database,
 * and stays: the updates of a draft, its own data, and the switches of a downtime. Of one that the database does not have nobody knows
 * the switches, so its messages are off.
 *
 * @param event - the public event.
 * @param present - the event in the database; `null` when it has none.
 * @param isPageRight - whether the page wins also over what was changed in the database later.
 * @returns the event as it is to be; `null` when the database has it as new as the page.
 */
export function mergePublicEvent(
  event: ISiteEvent,
  present: EventRecord | null,
  isPageRight: boolean,
): EventRecord | null {
  const published = toEventRecord(event);
  if (present === null) return withoutMessages(published);
  const isAsNew = event.updatedAtMs === present.updatedAt;
  if (isAsNew || (!isPageRight && event.updatedAtMs < present.updatedAt)) return null;
  const { createdAt, isBackfilled, metadataJson, origin } = present;
  const merged = {
    ...published,
    ...{ createdAt, isBackfilled, metadataJson, origin },
    // Whoever changed it since may have been a person, and then nothing closes it by itself any more.
    isAutomatic: false,
    updates: mergeUpdates(published.updates, present.updates),
  };
  return isDowntimeRecord(merged) && isDowntimeRecord(present)
    ? { ...merged, steps: moveSteps(present.steps, merged) }
    : merged;
}

/** @returns the switches of a downtime with the times of its window, which may have been moved since the backup. */
function moveSteps(
  { claim, end, release, start, telling }: IDowntimeSteps,
  { scheduledFor, scheduledUntil }: IDowntimeWindow,
): IDowntimeSteps {
  return {
    start: { ...start, dueAt: scheduledFor },
    claim: { ...claim, dueAt: scheduledFor },
    end: { ...end, dueAt: scheduledUntil },
    release: { ...release, dueAt: scheduledUntil },
    telling,
  };
}

/** @returns an event of which subscribers hear nothing by themselves. */
export function withoutMessages(record: EventRecord): EventRecord {
  if (!isDowntimeRecord(record)) return record;
  return { ...record, steps: { ...record.steps, telling: silentTelling } };
}

/** @returns the public updates, and those that only the team sees, in the order of their times. */
function mergeUpdates(
  published: readonly IIncidentUpdate[],
  present: readonly IIncidentUpdate[],
): IIncidentUpdate[] {
  const presentById = new Map(present.map((update) => [update.id, update]));
  const publicUpdates = published.map((update) => {
    const known = presentById.get(update.id);
    if (known === undefined) return update;
    // The page does not tell which components a maker named, so an update that is as it was stays as it was written.
    return isAsItWas(update, known) ? known : { ...update, isTellingWanted: known.isTellingWanted };
  });
  const ownUpdates = present.filter(({ isPublic }) => !isPublic);
  return [...ownUpdates, ...publicUpdates].sort((one, other) =>
    one.displayAt === other.displayAt
      ? one.createdAt - other.createdAt
      : one.displayAt - other.displayAt,
  );
}

function isAsItWas(published: IIncidentUpdate, known: IIncidentUpdate): boolean {
  return (
    published.body === known.body &&
    published.displayAt === known.displayAt &&
    published.editedAt === known.editedAt
  );
}
