import { emergencyLimits } from '../constants/emergency-limits.constant.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import type { IDowntimeWindow } from '../interfaces/i-downtime-window.js';
import type {
  EmergencyFile,
  IAddDowntimeFields,
  IEmergencyFileHead,
  IOpenIncidentFields,
} from '../interfaces/i-emergency-file.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import type { IIncidentUpdateFields } from '../interfaces/i-incident-update-fields.js';

/** The state each action goes to by itself. */
const statesByAction: ReadonlyMap<EmergencyAction, IncidentState> = new Map([
  [EmergencyAction.resolve, IncidentState.resolved],
  [EmergencyAction.startDowntime, IncidentState.inProgress],
  [EmergencyAction.finishDowntime, IncidentState.completed],
  [EmergencyAction.cancelDowntime, IncidentState.cancelled],
]);

/** The actions about planned downtime. */
const downtimeActions: readonly EmergencyAction[] = [
  EmergencyAction.addDowntime,
  EmergencyAction.startDowntime,
  EmergencyAction.finishDowntime,
  EmergencyAction.cancelDowntime,
  EmergencyAction.changeDowntime,
];

/**
 * What every file says of telling people: nothing. Hours may have passed when the admin takes it in, so nobody is ever told
 * by itself (F50, design part 1 §5.4).
 */
const tellsNobody = { isTellingWanted: false };

/** An opening with both of its ids. */
type WithIds<TOpening extends IIncidentOpening | IDowntimeOpening> = TOpening &
  Required<Pick<TOpening, 'id' | 'updateId'>>;

/** An update with its id, its time and whatever else its file says. */
export type EmergencyUpdateFields = IIncidentUpdateFields &
  Required<Pick<IIncidentUpdateFields, 'updateId' | 'displayAt'>>;

/** @returns whether an action opens something, so that the command line makes the id of it. */
export function isOpeningAction(action: EmergencyAction): boolean {
  return action === EmergencyAction.openIncident || action === EmergencyAction.addDowntime;
}

/** @returns whether an action is about planned downtime, and not about an incident or a component. */
export function isDowntimeAction(action: EmergencyAction): boolean {
  return downtimeActions.includes(action);
}

/** @returns when a file was written, in milliseconds since 1970. */
export function readFileTime({ at }: Pick<IEmergencyFileHead, 'at'>): number {
  return Date.parse(at);
}

/** @returns whether a time is so far ahead of a reader's clock that it can only come from a wrong one. */
export function isFarAhead(atMs: number, nowMs: number): boolean {
  return atMs > nowMs + emergencyLimits.maximumAheadMs;
}

/**
 * Says what an `openIncident` opens (F50, design part 1 §5.4). The page and the database both take it from here, so that the
 * incident has the same ids and times in both.
 *
 * @param head - the file.
 * @param fields - its fields.
 * @returns the opening. The id of its first update is the file's.
 */
export function toIncidentOpening(
  head: IEmergencyFileHead,
  { name, state, message, components, startedAt }: IOpenIncidentFields,
): WithIds<IIncidentOpening> {
  return {
    ...{ id: head.incidentId ?? '', updateId: head.id, name, state, message, components },
    displayAt: readFileTime(head),
    startedAt: startedAt === undefined ? undefined : Date.parse(startedAt),
    ...tellsNobody,
  };
}

/**
 * Says what an `addDowntime` opens, as {@link toIncidentOpening} does.
 *
 * @param head - the file.
 * @param fields - its fields.
 * @returns the opening. A downtime whose planned start had come when the file was written is running.
 */
export function toDowntimeOpening(
  head: IEmergencyFileHead,
  { name, message, componentIds, scheduledFor, scheduledUntil }: IAddDowntimeFields,
): WithIds<IDowntimeOpening> {
  const atMs = readFileTime(head);
  const startMs = Date.parse(scheduledFor);
  return {
    ...{ id: head.incidentId ?? '', updateId: head.id, name, message, componentIds },
    ...{ scheduledFor: startMs, scheduledUntil: Date.parse(scheduledUntil), displayAt: atMs },
    state: startMs <= atMs ? IncidentState.inProgress : IncidentState.scheduled,
    ...tellsNobody,
  };
}

/**
 * Says what a file adds to the timeline of an incident or a downtime, as {@link toIncidentOpening} does.
 *
 * @param file - the file.
 * @returns the update, whose id is the file's; its text is missing when the file has none.
 */
export function toEmergencyUpdate(file: EmergencyFile): EmergencyUpdateFields {
  const { action, fields } = file;
  const isUpdate = action === EmergencyAction.addUpdate || action === EmergencyAction.resolve;
  return {
    ...{ updateId: file.id, displayAt: readFileTime(file) },
    state: action === EmergencyAction.addUpdate ? fields.state : statesByAction.get(action),
    message: 'message' in fields ? fields.message : undefined,
    components: isUpdate ? fields.components : undefined,
    ...tellsNobody,
  };
}

/**
 * Says how a file moves the window of a downtime.
 *
 * @param file - the file.
 * @returns the new times; none for any action but `changeDowntime`, and for one that only tells something.
 */
export function toChangedWindow(file: EmergencyFile): Partial<IDowntimeWindow> {
  if (file.action !== EmergencyAction.changeDowntime) return {};
  const { scheduledFor, scheduledUntil } = file.fields;
  return {
    ...(scheduledFor === undefined ? {} : { scheduledFor: Date.parse(scheduledFor) }),
    ...(scheduledUntil === undefined ? {} : { scheduledUntil: Date.parse(scheduledUntil) }),
  };
}

/**
 * Puts files in the order in which they count (F50, design part 1 §5.4): by time, then by id. A file is always later than
 * those its writer had seen, because `EmergencyFileService` gives it such a time.
 *
 * @param files - the files.
 * @returns the files in order.
 */
export function orderEmergencyFiles(files: readonly EmergencyFile[]): EmergencyFile[] {
  return files.toSorted((one, other) =>
    comparePlaces([readFileTime(one), one.id], [readFileTime(other), other.id]),
  );
}

/** Compares two places in a timeline, each a time and the id of what is there. */
export function comparePlaces(
  [oneMs, oneId]: readonly [number, string],
  [otherMs, otherId]: readonly [number, string],
): number {
  if (oneMs !== otherMs) return oneMs - otherMs;
  if (oneId === otherId) return 0;
  return oneId < otherId ? -1 : 1;
}
