import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type {
  EmergencyFile,
  IAddDowntimeFields,
  IEmergencyFileHead,
  IOpenIncidentFields,
} from '../interfaces/i-emergency-file.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import { assertDowntimeFields } from './downtime-fields.function.js';
import { assertDowntimeMoveAllowed } from './downtime-move.function.js';
import { describeNewDowntime, resolveOpeningFields } from './downtime-opening.function.js';
import {
  type EmergencyUpdateFields,
  readFileTime,
  toDowntimeOpening,
  toIncidentOpening,
} from './emergency-fields.function.js';
import {
  assertIncidentName,
  assertUpdateText,
  orderIncidentUpdates,
} from './incident-check.function.js';
import { assertMoveAllowed } from './incident-move.function.js';
import { describeNewIncident } from './incident-opening.function.js';
import { describeNextUpdate } from './incident-update.function.js';
import { assertMomentsInRange } from './moment-range.function.js';
import { type EventRecord, isDowntimeRecord } from './site-event-record.function.js';

const maker = ChangeActorKind.emergency;

/**
 * Opens what a file opens, with the checks of the admin's services (F50, design part 1 §5.4).
 *
 * @param file - an `openIncident` or an `addDowntime`.
 * @param componentIds - the ids of the components on the page.
 * @returns the incident or the downtime with its first update.
 * @throws {ChangeRefusedException} when a rule does not let it be opened.
 * @throws {TargetMissingException} when one of its components is not on the page.
 */
export function openRecord(file: EmergencyFile, componentIds: ReadonlySet<string>): EventRecord {
  if (file.id === file.incidentId) throw new ChangeRefusedException(ChangeRefusal.idTaken);
  if (file.action === EmergencyAction.openIncident) {
    return openIncident(file, file.fields, componentIds);
  }
  if (file.action === EmergencyAction.addDowntime) {
    return openDowntime(file, file.fields, componentIds);
  }
  throw new Error(`"${file.action}" opens nothing.`);
}

/** Opens an incident, as `IncidentService.open` does. */
function openIncident(
  head: IEmergencyFileHead,
  fields: IOpenIncidentFields,
  componentIds: ReadonlySet<string>,
): IIncident {
  const atMs = readFileTime(head);
  const opening = toIncidentOpening(head, fields);
  assertMomentsInRange(opening);
  assertMoveAllowed(maker, null, [null, opening.state], atMs);
  assertIncidentName(opening.name);
  assertClaimsKnown(opening.components ?? [], componentIds);
  const incident = describeNewIncident(opening, maker, atMs);
  incident.updates.forEach(assertUpdateText);
  orderIncidentUpdates(incident, atMs, [opening.startedAt]);
  return incident;
}

/** Opens a downtime, as `DowntimeService.open` does. */
function openDowntime(
  head: IEmergencyFileHead,
  fields: IAddDowntimeFields,
  componentIds: ReadonlySet<string>,
): IDowntime {
  const opening = toDowntimeOpening(head, fields);
  assertMomentsInRange(opening);
  const downtime = describeNewDowntime(opening, maker, readFileTime(head));
  assertDowntimeMoveAllowed(maker, null, [null, downtime.state]);
  assertDowntimeFields(resolveOpeningFields(opening));
  assertClaimsKnown(downtime.components, componentIds);
  downtime.updates.forEach(assertUpdateText);
  return downtime;
}

/**
 * Refuses a component that is not on the page.
 *
 * @param claims - what is said of components.
 * @param knownIds - the ids of those that may be spoken of.
 * @throws {TargetMissingException} when one is not among them.
 */
export function assertClaimsKnown(
  claims: readonly IClaimedStatus[],
  knownIds: ReadonlySet<string>,
): void {
  if (claims.some(({ id }) => !knownIds.has(id))) {
    throw new TargetMissingException(ChangeTargetKind.component);
  }
}

/**
 * Adds only the text of a file whose change does not fit: the state stays (F50, design part 1 §5.4, "Taking in").
 *
 * @param record - the incident or the downtime.
 * @param fields - what the file says.
 * @returns the record with the text in its place.
 * @throws {ChangeRefusedException} when there is no text, or it would come before the first update.
 */
export function joinText(record: EventRecord, fields: EmergencyUpdateFields): EventRecord {
  const { displayAt, isTellingWanted, message, updateId } = fields;
  const said = { displayAt, isTellingWanted, message, updateId };
  const { update } = describeNextUpdate(record, said, displayAt);
  return insertUpdate(record, update);
}

/**
 * Puts an update in its place by time.
 *
 * @param record - the incident or the downtime.
 * @param update - the new update.
 * @returns the record with the update.
 * @throws {ChangeRefusedException} when it has no text, or too long a one.
 */
export function insertUpdate<TRecord extends EventRecord>(
  record: TRecord,
  update: IIncidentUpdate,
): TRecord {
  assertUpdateText(update);
  // The updates of a downtime begin when it is planned, long before it starts.
  const startedAt = isDowntimeRecord(record) ? -Infinity : record.startedAt;
  const updates = orderIncidentUpdates(
    { startedAt, updates: [...record.updates, update] },
    update.displayAt,
    [],
  );
  return { ...record, updates };
}
