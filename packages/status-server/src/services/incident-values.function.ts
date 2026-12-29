import {
  ComponentStatus,
  type IClaimedStatus,
  type IIncident,
  IncidentImpact,
  IncidentState,
} from '@stainlex/status';

import { incidentTextLimits } from '../constants/incident-text-limits.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import type { ITypedTime } from '../interfaces/i-typed-time.js';
import { toDayField, toTypedTime } from './incident-time.function.js';
import { readList, readText } from './sent-form.function.js';

const partPrefix = 'part-';
const { errors: errorWords } = incidentWords;

/** @returns the name of the field with the status of a component. */
export function toPartField(componentId: string): string {
  return `${partPrefix}${componentId}`;
}

/** The fields of a new report. */
export const emptyValues: IIncidentValues = {
  name: '',
  state: IncidentState.investigating,
  message: '',
  statuses: new Map(),
  impact: '',
  start: toTypedTime(null, 'UTC'),
  end: toTypedTime(null, 'UTC'),
  isOver: false,
};

/**
 * Turns an incident into what the fields of its forms hold.
 *
 * @param incident - the incident as it is.
 * @param timeZone - the page's zone.
 * @returns the values. The message is empty, because an update is a new text.
 */
export function toIncidentValues(incident: IIncident, timeZone: string): IIncidentValues {
  return {
    name: incident.name,
    state: incident.state,
    message: '',
    statuses: new Map(incident.components.map(({ id, status }) => [id, status])),
    impact: incident.impactOverride ?? '',
    start: toTypedTime(incident.startedAt, timeZone),
    end: toTypedTime(incident.resolvedAt, timeZone),
    isOver: false,
  };
}

/**
 * Makes the hidden fields that say what the form held at first.
 *
 * @param seen - the values at first.
 * @returns the fields by name.
 */
export function toSeenFields(seen: IIncidentValues): Record<string, string> {
  return {
    seenName: seen.name,
    seenState: seen.state,
    seenImpact: seen.impact,
    seenParts: [...seen.statuses].map(([id, status]) => `${id}:${status}`).join(' '),
    seenStartDate: seen.start.dateText,
    seenStartTime: seen.start.timeText,
    seenEndDate: seen.end.dateText,
    seenEndTime: seen.end.timeText,
  };
}

/**
 * Reads a sent form about an incident. A field the form does not have is empty.
 *
 * @param form - the form.
 * @returns what the person left in it, and what it held at first.
 * @throws {RequestRefusedException} 400 for a choice that no form of ours offers.
 */
export function readIncidentForm(form: FormData): ISentIncidentForm {
  const sentParts = [...form.keys()]
    .filter((name) => name.startsWith(partPrefix))
    .map((name): [string, string] => [name.slice(partPrefix.length), readText(form, name)]);
  const seenParts = readList(form, 'seenParts').map((part): [string, string] => {
    const [id = '', status = ''] = part.split(':');
    return [id, status];
  });
  return {
    values: {
      name: readText(form, 'name'),
      state: requireChoice(form, 'state', Object.values(IncidentState)),
      message: readText(form, 'message').replaceAll('\r\n', '\n'),
      statuses: toStatuses(sentParts),
      impact: requireChoice(form, 'impact', Object.values(IncidentImpact)),
      start: readTypedTime(form, 'start'),
      end: readTypedTime(form, 'end'),
      isOver: form.has('isOver'),
    },
    seen: {
      ...emptyValues,
      name: readText(form, 'seenName'),
      state: readText(form, 'seenState'),
      statuses: toStatuses(seenParts),
      impact: readText(form, 'seenImpact'),
      start: {
        dateText: readText(form, 'seenStartDate'),
        timeText: readText(form, 'seenStartTime'),
      },
      end: { dateText: readText(form, 'seenEndDate'), timeText: readText(form, 'seenEndTime') },
    },
    readBack: readText(form, 'readBack'),
  };
}

/**
 * Reads the state a form gives an incident.
 *
 * @param states - the states the form offers.
 * @param text - the state it names.
 * @returns the state.
 * @throws {RequestRefusedException} 400 for any other.
 */
export function requireStateOf(states: readonly IncidentState[], text: string): IncidentState {
  const state = states.find((candidate) => String(candidate) === text);
  if (state === undefined) {
    throw new RequestRefusedException(400);
  }
  return state;
}

/** @returns the choice; empty when the form has no such field. */
function requireChoice(form: FormData, name: string, choices: readonly string[]): string {
  const choice = readText(form, name);
  if (choice !== '' && !choices.includes(choice)) {
    throw new RequestRefusedException(400);
  }
  return choice;
}

/** @returns the statuses by component, without the components that are not affected. */
function toStatuses(parts: ReadonlyArray<[string, string]>): ReadonlyMap<string, string> {
  const affected = parts.filter(([, status]) => status !== '');
  if (affected.some(([, status]) => !isComponentStatus(status))) {
    throw new RequestRefusedException(400);
  }
  return new Map(affected);
}

/** @returns whether a text is the name of a status. */
export function isComponentStatus(text: string): text is ComponentStatus {
  return (Object.values(ComponentStatus) as string[]).includes(text);
}

/** Reads a typed time. A day that was chosen of a date with two readings takes the place of the date. */
export function readTypedTime(form: FormData, prefix: 'start' | 'end'): ITypedTime {
  const chosenDay = readText(form, `${prefix}Day`);
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(chosenDay) && !Number.isNaN(Date.parse(chosenDay));
  return {
    dateText: isDay ? toDayField(chosenDay) : readText(form, `${prefix}Date`),
    timeText: readText(form, `${prefix}Time`),
  };
}

/** @returns whether two typed times are the same text. */
export function isSameTypedTime(one: ITypedTime, other: ITypedTime): boolean {
  return one.dateText === other.dateText && one.timeText === other.timeText;
}

/**
 * Lists the components whose status the person changed. A component that was named cannot be unnamed, so it is then said to
 * work.
 *
 * @param sent - the form.
 * @returns what the update says of components. The same form always gives the same list, so that sending it twice is one
 *   change.
 */
export function listChangedParts({ values, seen }: ISentIncidentForm): IClaimedStatus[] {
  const ids = [...new Set([...seen.statuses.keys(), ...values.statuses.keys()])];
  return ids
    .filter((id) => values.statuses.get(id) !== seen.statuses.get(id))
    .map((id) => {
      const status = values.statuses.get(id) ?? '';
      return { id, status: isComponentStatus(status) ? status : ComponentStatus.operational };
    });
}

/**
 * Puts what the person changed over what the page has by now (F50, design part 1 §4.2), so that sending the form again takes
 * back nobody else's change.
 *
 * @param sent - the form.
 * @param present - the values of the incident as it is now.
 * @returns the values to show.
 */
export function rebaseValues(
  { values, seen }: ISentIncidentForm,
  present: IIncidentValues,
): IIncidentValues {
  const changedParts = listChangedParts({ values, seen, readBack: '' });
  return {
    ...values,
    name: values.name === seen.name ? present.name : values.name,
    state: values.state === seen.state ? present.state : values.state,
    impact: values.impact === seen.impact ? present.impact : values.impact,
    start: isSameTypedTime(values.start, seen.start) ? present.start : values.start,
    end: isSameTypedTime(values.end, seen.end) ? present.end : values.end,
    statuses: new Map([
      ...present.statuses,
      ...changedParts.map(({ id, status }): [string, string] => [id, status]),
    ]),
  };
}

/** @returns what is wrong with a title, by the name of its field. */
export function checkName({ name }: IIncidentValues): ReadonlyMap<string, string> {
  if (name === '') {
    return new Map([['name', errorWords.nameMissing]]);
  }
  const isTooLong = name.length > incidentTextLimits.name;
  return new Map(isTooLong ? [['name', errorWords.nameTooLong]] : []);
}

/** @returns what is wrong with the text of an update, by the name of its field. */
export function checkMessage({ message }: IIncidentValues): ReadonlyMap<string, string> {
  if (message === '') {
    return new Map([['message', errorWords.messageMissing]]);
  }
  const isTooLong = message.length > incidentTextLimits.message;
  return new Map(isTooLong ? [['message', errorWords.messageTooLong]] : []);
}

/** @returns what is wrong with the components of an update that resolves its incident, by the name of their field. */
export function checkResolvedParts(sent: ISentIncidentForm): ReadonlyMap<string, string> {
  const isStillClaimed =
    sent.values.state === String(IncidentState.resolved) &&
    listChangedParts(sent).some(({ status }) => status !== ComponentStatus.operational);
  return new Map(isStillClaimed ? [['parts', errorWords.claimAfterResolving]] : []);
}
