import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import type { IChange } from '../interfaces/i-change.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import { toChangeTexts } from './change-texts.function.js';
import { toDowntimeTexts } from './downtime-fields.function.js';
import {
  toChangedWindow,
  toDowntimeOpening,
  toEmergencyUpdate,
  toIncidentOpening,
} from './emergency-fields.function.js';
import { toIncidentTexts } from './incident-texts.function.js';

/** What the change log says of a change besides who made it. */
type LoggedDeed = Pick<IChange, 'action' | 'target' | 'writtenTexts'>;

/**
 * Says what the change log keeps of a file, in the words of the services that make the same change in the admin.
 *
 * @param file - the file.
 * @returns the deed.
 */
export function describeFileDeed(file: EmergencyFile): LoggedDeed {
  if (file.action === EmergencyAction.setComponent) {
    const { componentId, status } = file.fields;
    const target = { kind: ChangeTargetKind.component, id: componentId };
    return { action: 'change', target, writtenTexts: toChangeTexts({ ownStatus: status }) };
  }
  const target = { kind: ChangeTargetKind.incident, id: file.incidentId ?? '' };
  return { target, ...describeEventDeed(file) };
}

/** @returns what a file does to an incident or a downtime. */
function describeEventDeed(file: EmergencyFile): Omit<LoggedDeed, 'target'> {
  if (file.action === EmergencyAction.openIncident) {
    const opening = toIncidentOpening(file, file.fields);
    return { action: 'create', writtenTexts: toIncidentTexts(opening) };
  }
  if (file.action === EmergencyAction.addDowntime) {
    const opening = toDowntimeOpening(file, file.fields);
    return { action: 'create', writtenTexts: toDowntimeTexts(opening) };
  }
  if (file.action === EmergencyAction.changeDowntime) {
    return { action: 'change', writtenTexts: toWindowTexts(file) };
  }
  return { action: 'addUpdate', writtenTexts: toIncidentTexts(toEmergencyUpdate(file)) };
}

/** @returns the new times of a downtime, and what was said with them. */
function toWindowTexts(file: EmergencyFile): LoggedDeed['writtenTexts'] {
  const { displayAt, message, updateId } = toEmergencyUpdate(file);
  const said = message === undefined ? {} : { displayAt, message, updateId };
  return toDowntimeTexts({ ...toChangedWindow(file), ...said });
}

/**
 * Says what the change log keeps of a file of which only the text could be added.
 *
 * @param file - the file.
 * @returns the deed.
 */
export function describeTextDeed(file: EmergencyFile): LoggedDeed {
  const { displayAt, message, updateId } = toEmergencyUpdate(file);
  return {
    action: 'addUpdate',
    target: { kind: ChangeTargetKind.incident, id: file.incidentId ?? '' },
    writtenTexts: toIncidentTexts({ displayAt, message, updateId }),
  };
}
