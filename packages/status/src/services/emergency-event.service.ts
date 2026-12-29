import { DomainException } from '@stainlex/diagnostics';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeWindow } from '../interfaces/i-downtime-window.js';
import type { IEmergencyEvent, IEmergencyEventSource } from '../interfaces/i-emergency-event.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import { addDowntimeUpdate, describeChangedDowntime } from './downtime-update.function.js';
import {
  comparePlaces,
  type EmergencyUpdateFields,
  isDowntimeAction,
  isOpeningAction,
  readFileTime,
  toChangedWindow,
  toEmergencyUpdate,
} from './emergency-fields.function.js';
import {
  assertClaimsKnown,
  insertUpdate,
  joinText,
  openRecord,
} from './emergency-record.function.js';
import { assertMoveAllowed } from './incident-move.function.js';
import { describeNextUpdate } from './incident-update.function.js';
import { type EventRecord, isDowntimeRecord } from './site-event-record.function.js';

const maker = ChangeActorKind.emergency;

/** A file whose update is to be put into a timeline, with that update when it is there already. */
interface IFollower {
  file: EmergencyFile;
  recorded: IIncidentUpdate | null;
}

/** What the event has become, while its files are gone through. */
interface IProgress {
  record: EventRecord;
  heldIds: Set<string>;
  judgedIds: Set<string>;
  refusals: Map<string, DomainException>;
}

/**
 * Puts the files of `emergency/` into one incident or downtime (F50, design part 1 §5.4).
 *
 * @remarks
 * Every rule is that of the admin's own services: the tables of moves, the checks of texts and times, and the timelines.
 *
 * **The order in which files reach the page does not matter.** A late file is put in its place by time. The files after it
 * then go through the rules once more, because what they did may depend on what came before: a text added to an open
 * incident must not reopen one that somebody else resolved half a second earlier.
 */
export class EmergencyEventService {
  /**
   * Applies the files the page does not hold yet.
   *
   * @param source - the event as it is, and all of its files.
   * @returns the event with its files.
   */
  applyFiles(source: IEmergencyEventSource): IEmergencyEvent {
    const { files } = source;
    const heldIds = new Set(files.map(({ id }) => id).filter((id) => source.heldIds.has(id)));
    const refusals = new Map<string, DomainException>();
    const record = this.openEvent(source, heldIds, refusals);
    if (record === null) {
      const missing = new TargetMissingException(ChangeTargetKind.incident);
      const waiting = files.filter(({ id }) => !source.heldIds.has(id) && !refusals.has(id));
      waiting.forEach(({ id }) => refusals.set(id, missing));
      return { record, heldIds: new Set(), judgedIds: new Set(refusals.keys()), refusals };
    }
    const openedIds = files.filter(({ id }) => heldIds.has(id) && !source.heldIds.has(id));
    const judgedIds = new Set([...openedIds.map(({ id }) => id), ...refusals.keys()]);
    const progress = { record, heldIds, judgedIds, refusals };
    this.placeFollowers(progress, source);
    return progress;
  }

  /**
   * Finds the event, or opens it with the file that does.
   *
   * @returns the event; `null` when nothing opens it.
   */
  private openEvent(
    { componentIds, files, heldIds, record: present }: IEmergencyEventSource,
    heldNow: Set<string>,
    refusals: Map<string, DomainException>,
  ): EventRecord | null {
    let record = present;
    const openings = files.filter(({ action, id }) => !heldIds.has(id) && isOpeningAction(action));
    for (const file of openings) {
      const opened = attempt(file, refusals, () => {
        if (record !== null) throw new ChangeRefusedException(ChangeRefusal.idTaken);
        return openRecord(file, componentIds);
      });
      if (opened !== null) heldNow.add(file.id);
      record = opened ?? record;
    }
    return record;
  }

  /** Puts every update that is new, and every one a new update may change, in its place. */
  private placeFollowers(progress: IProgress, source: IEmergencyEventSource): void {
    const followers = listFollowers(progress.record.updates, source);
    const redone = new Set(followers.map(({ recorded }) => recorded));
    const updates = progress.record.updates.filter((update) => !redone.has(update));
    progress.record = { ...progress.record, updates };
    for (const follower of followers) {
      const { file } = follower;
      progress.judgedIds.add(file.id);
      const placed =
        attempt(file, progress.refusals, () => this.addFile(progress.record, follower, source)) ??
        attempt(file, progress.refusals, () => joinText(progress.record, toUpdate(follower)));
      if (placed === null) {
        progress.heldIds.delete(file.id);
      } else {
        progress.heldIds.add(file.id);
        progress.record = keepRecorded(placed, follower);
      }
    }
  }

  /** Applies one file, as the admin's services would; throws when it does not fit. */
  private addFile(
    record: EventRecord,
    follower: IFollower,
    source: IEmergencyEventSource,
  ): EventRecord {
    const isAboutDowntime = isDowntimeAction(follower.file.action);
    if (!isDowntimeRecord(record) && !isAboutDowntime) {
      return addToIncident(record, toUpdate(follower), source.componentIds);
    }
    if (isDowntimeRecord(record) && isAboutDowntime) {
      return addToDowntime(record, follower, source);
    }
    throw new TargetMissingException(ChangeTargetKind.incident);
  }
}

/** Adds an update to an incident, as `IncidentService.update` does. */
function addToIncident(
  incident: IIncident,
  fields: EmergencyUpdateFields,
  componentIds: ReadonlySet<string>,
): IIncident {
  const knownIds = new Set([...componentIds, ...incident.components.map(({ id }) => id)]);
  assertClaimsKnown(fields.components ?? [], knownIds);
  const { from, update } = describeNextUpdate(incident, fields, fields.displayAt);
  assertMoveAllowed(maker, incident, [from, update.state], fields.displayAt);
  return insertUpdate(incident, update);
}

/** Changes a downtime, or adds an update to it, as `DowntimeService` does. */
function addToDowntime(
  downtime: IDowntime,
  follower: IFollower,
  source: IEmergencyEventSource,
): IDowntime {
  const fields = toUpdate(follower);
  const isChange = follower.file.action === EmergencyAction.changeDowntime;
  const changed = isChange ? changeWindow(downtime, follower, source) : downtime;
  if (isChange && fields.message === undefined) return changed;
  return { ...changed, updates: addDowntimeUpdate(maker, changed, fields, fields.displayAt) };
}

/** Moves the window of a downtime, judged by where it stood when the file was written. */
function changeWindow(
  downtime: IDowntime,
  follower: IFollower,
  source: IEmergencyEventSource,
): IDowntime {
  const { displayAt } = toUpdate(follower);
  const before = downtime.updates.findLast((update) => update.displayAt <= displayAt);
  if (before === undefined) throw new ChangeRefusedException(ChangeRefusal.timeOutOfOrder);
  const present = { ...downtime, state: before.state };
  // One the page holds has moved it already.
  const window = follower.recorded === null ? selectWindow(follower.file, source) : {};
  return { ...describeChangedDowntime(maker, present, window), state: downtime.state };
}

/** @returns the times a file sets, without those that a later file, which the page holds, has set since. */
function selectWindow(
  file: EmergencyFile,
  { files, heldIds }: IEmergencyEventSource,
): Partial<IDowntimeWindow> {
  const laterFiles = files.slice(files.indexOf(file) + 1).filter(({ id }) => heldIds.has(id));
  const setLater = new Set(laterFiles.flatMap((later) => Object.keys(toChangedWindow(later))));
  return Object.fromEntries(
    Object.entries(toChangedWindow(file)).filter(([name]) => !setLater.has(name)),
  );
}

/**
 * Lists the files whose updates are to be placed: the new ones, and the held ones after the first of them. An update of a
 * held file that is not in the timeline any more was deleted in the admin, and stays so.
 */
function listFollowers(
  updates: readonly IIncidentUpdate[],
  { files, heldIds }: IEmergencyEventSource,
): IFollower[] {
  const candidates = files.filter(({ action }) => !isOpeningAction(action));
  const first = candidates.find(({ id }) => !heldIds.has(id));
  if (first === undefined) return [];
  return candidates
    .flatMap((file): IFollower[] => {
      if (!heldIds.has(file.id)) return [{ file, recorded: null }];
      const recorded = updates.find(({ id }) => id === file.id);
      return recorded === undefined ? [] : [{ file, recorded }];
    })
    .filter((follower) => comparePlaces(toPlace(follower), [readFileTime(first), first.id]) >= 0)
    .sort((one, other) => comparePlaces(toPlace(one), toPlace(other)));
}

/** @returns where the update of a file belongs. Somebody may have corrected the time of one that is on the page. */
function toPlace({ file, recorded }: IFollower): readonly [number, string] {
  return [recorded?.displayAt ?? readFileTime(file), file.id];
}

/** @returns the update of a file, at its place. */
function toUpdate(follower: IFollower): EmergencyUpdateFields {
  return { ...toEmergencyUpdate(follower.file), displayAt: toPlace(follower)[0] };
}

/** @returns the record with the text and the times an update had, which somebody may have corrected. */
function keepRecorded(record: EventRecord, { recorded }: IFollower): EventRecord {
  if (recorded === null) return record;
  const { body, createdAt, editedAt, isTellingWanted } = recorded;
  const kept = { body, createdAt, editedAt, isTellingWanted };
  const updates = record.updates.map((update) =>
    update.id === recorded.id ? { ...update, ...kept } : update,
  );
  return { ...record, updates };
}

/** Tries something with a file; when a rule refuses it, notes the first reason and gives `null`. */
function attempt<TResult>(
  { id }: EmergencyFile,
  refusals: Map<string, DomainException>,
  run: () => TResult,
): TResult | null {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof DomainException)) throw error;
    if (!refusals.has(id)) refusals.set(id, error);
    return null;
  }
}
