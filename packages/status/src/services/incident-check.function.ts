import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { readComponents } from './read-components.function.js';

/** Statuspage's limits (raw 15 §1, https://developer.statuspage.io/, retrieved 2026-12-28; appendix §A). */
export const [maximumNameLength, maximumMessageLength] = [255, 25_000];

/** Refuses a name that is empty or too long (F50, SP-29). */
export function assertIncidentName(name: string): void {
  if (name.trim() === '') throw new ChangeRefusedException(ChangeRefusal.nameMissing);
  if (name.length > maximumNameLength) throw new ChangeRefusedException(ChangeRefusal.nameTooLong);
}

/** Refuses a text that is too long, or an empty one that readers would see (F50, SP-31). */
export function assertUpdateText({ body, isPublic }: IIncidentUpdate): void {
  if (isPublic) assertReadersText(body);
  assertTextLength(body);
}

/** Refuses a text for readers that is empty or too long, whether of an update or of a postmortem. */
export function assertReadersText(text: string): void {
  if (text.trim() === '') throw new ChangeRefusedException(ChangeRefusal.messageMissing);
  assertTextLength(text);
}

function assertTextLength(text: string): void {
  if (text.length > maximumMessageLength) {
    throw new ChangeRefusedException(ChangeRefusal.messageTooLong);
  }
}

/**
 * Refuses times that contradict each other (F50, design part 1 §5.4, part 2 §7).
 *
 * @param incident - the incident as it is to be, its updates in their old order, a new one last.
 * @param atMs - the time now. A time that is on record already may be later, when it came from a clock that is ahead.
 * @param newTimes - the times this change sets.
 * @returns the updates in the order of their times.
 * @throws {ChangeRefusedException} when one of the new times is still to come, or the incident starts after an update that
 *   readers see.
 */
export function orderIncidentUpdates(
  { startedAt, updates }: Pick<IIncident, 'startedAt' | 'updates'>,
  atMs: number,
  newTimes: ReadonlyArray<number | undefined>,
): IIncidentUpdate[] {
  if (newTimes.some((time) => time !== undefined && time > atMs)) {
    throw new ChangeRefusedException(ChangeRefusal.timeInFuture);
  }
  // The sort keeps the order of equal times, as the query does.
  const ordered = updates.toSorted((a, b) => a.displayAt - b.displayAt);
  if (ordered.some(({ isPublic, displayAt }) => isPublic && displayAt < startedAt)) {
    throw new ChangeRefusedException(ChangeRefusal.timeOutOfOrder);
  }
  return ordered;
}

/**
 * Refuses a component that is not on the page (F50, SP-32).
 *
 * @param reader - the content write's reader.
 * @param pageId - the page.
 * @param claimed - what the update says.
 * @param known - what the incident is about already. A component that was archived since may still be spoken of.
 * @throws {TargetMissingException} when a component is not there.
 */
export async function assertComponentsKnown(
  reader: IStatusReader,
  pageId: string,
  claimed: readonly IClaimedStatus[],
  known: readonly IClaimedStatus[],
): Promise<void> {
  const knownIds = new Set(known.map(({ id }) => id));
  const newIds = claimed.map(({ id }) => id).filter((id) => !knownIds.has(id));
  if (newIds.length === 0) return;
  const components = await readComponents(reader, pageId);
  const currentIds = new Set(
    components.filter(({ archivedAt }) => archivedAt === null).map(({ id }) => id),
  );
  if (newIds.some((id) => !currentIds.has(id))) {
    throw new TargetMissingException(ChangeTargetKind.component);
  }
}
