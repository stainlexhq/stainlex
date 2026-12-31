import type { IComponent, IDowntime, ITypedDowntimeWindow } from '@stainlex/status';

import type { IDowntimeValues } from '../interfaces/i-downtime-values.js';
import type { ISentDowntimeForm } from '../interfaces/i-sent-downtime-form.js';
import { readTypedTime } from './incident-values.function.js';
import { readList, readText } from './sent-form.function.js';
import { tellFields } from './tell-form.function.js';

/** The names of the values that say together when it starts: one of them alone means nothing. */
const startNames = ['startDate', 'startTime', 'which'] as const;

/** The names of what happens by itself. */
const switchNames = ['isStarting', 'isEnding', 'isReleasing'] as const;

/** The names of what subscribers are told. */
export const tellNames = ['isTelling', 'isReminding', 'isTellingStart', 'isTellingEnd'] as const;

/** What subscribers are told, as the form holds it. */
type TellValues = Pick<IDowntimeValues, (typeof tellNames)[number]>;

/** The names of all the values, by which the form sends back what they were at first. */
const valueNames = [
  ...([...startNames, 'length', 'name', 'parts', 'message'] as const),
  ...switchNames,
  ...tellNames,
] as const;

/** @returns the name of the hidden field with what a field held at first. */
function toSeenField(name: string): string {
  return `seen-${name}`;
}

/**
 * Finds the components a form offers.
 *
 * @param components - all of them, in the page's order.
 * @param named - the ids of the ones the downtime is about already, which stay on offer when they are archived.
 * @returns the components.
 */
export function listOfferedComponents(
  components: readonly IComponent[],
  named: string,
): readonly IComponent[] {
  const namedIds = new Set(named.split(' '));
  return components.filter(({ id, archivedAt }) => archivedAt === null || namedIds.has(id));
}

/** @returns the values of new downtime. The only component there is, is ticked. */
export function createValues(
  components: readonly IComponent[],
  window: ITypedDowntimeWindow,
): IDowntimeValues {
  const offered = listOfferedComponents(components, '');
  const parts = offered.length === 1 ? offered.map(({ id }) => id).join('') : '';
  const switches = { isStarting: 'on', isEnding: 'on', isReleasing: 'on' };
  const told = mapTellValues(() => 'on');
  return { ...window, name: '', parts, message: '', ...switches, ...told };
}

/**
 * Turns a downtime into what the fields of its form hold.
 *
 * @param downtime - the downtime as it is.
 * @param components - the components, in the page's order.
 * @param window - its window, in the person's zone.
 * @returns the values.
 */
export function toDowntimeValues(
  downtime: IDowntime,
  components: readonly IComponent[],
  window: ITypedDowntimeWindow,
): IDowntimeValues {
  const ids = new Set(downtime.components.map(({ id }) => id));
  const { telling } = downtime.steps;
  return {
    ...window,
    name: downtime.name,
    parts: toParts(components, ids),
    message: findPresentMessage(downtime),
    isStarting: toSwitchText(downtime.steps.start.isOn),
    isEnding: toSwitchText(downtime.steps.end.isOn),
    isReleasing: toSwitchText(downtime.steps.release.isOn),
    isTelling: 'on',
    isReminding: toSwitchText(telling.isReminding),
    isTellingStart: toSwitchText(telling.isTellingStart),
    isTellingEnd: toSwitchText(telling.isTellingEnd),
  };
}

/** @returns a value for each thing that subscribers are told. */
function mapTellValues(read: (name: (typeof tellNames)[number]) => string): TellValues {
  return {
    ...{ isTelling: read('isTelling'), isReminding: read('isReminding') },
    ...{ isTellingStart: read('isTellingStart'), isTellingEnd: read('isTellingEnd') },
  };
}

/** @returns what a box to tick sends. */
function toSwitchText(isOn: boolean): string {
  return isOn ? 'on' : '';
}

/** @returns what readers were told last. */
export function findPresentMessage({ updates }: IDowntime): string {
  return updates.at(-1)?.body ?? '';
}

/** @returns the names of the chosen components, in the page's order. */
export function listChosenNames(
  components: readonly IComponent[],
  { parts }: Pick<IDowntimeValues, 'parts'>,
): string[] {
  const ids = new Set(parts.split(' '));
  return components.filter(({ id }) => ids.has(id)).map(({ name }) => name);
}

/** @returns the hidden fields that say what the form held at first. */
export function toSeenFields(seen: IDowntimeValues): Record<string, string> {
  return Object.fromEntries(valueNames.map((name) => [toSeenField(name), seen[name]]));
}

/**
 * Reads the form of a downtime.
 *
 * @param form - the form.
 * @param components - the components, in the page's order.
 * @returns what the person left in it, and what it held at first.
 */
export function readDowntimeForm(
  form: FormData,
  components: readonly IComponent[],
): ISentDowntimeForm {
  const seen = readSeenValues(form);
  const { dateText: startDate, timeText: startTime } = readTypedTime(form, 'start');
  const offered = listOfferedComponents(components, seen.parts);
  const ticked = form.has('all') ? offered.map(({ id }) => id) : readList(form, 'part');
  return {
    values: {
      ...{ startDate, startTime, which: readText(form, 'which') },
      ...{ length: readText(form, 'length'), name: readText(form, 'name') },
      parts: toParts(components, new Set(ticked)),
      message: readText(form, 'message').replaceAll('\r\n', '\n'),
      ...{ isStarting: readText(form, 'isStarting'), isEnding: readText(form, 'isEnding') },
      isReleasing: readText(form, 'isReleasing'),
      // A form that could not offer them leaves what is told later as it was, and has nobody told now: it said so.
      ...mapTellValues((name) =>
        form.has(tellFields.offered) ? readText(form, name) : seen[name],
      ),
      isTelling: form.has(tellFields.offered) ? readText(form, 'isTelling') : '',
    },
    seen,
    readBack: readText(form, 'readBack'),
    seenOverlapIds: readList(form, 'seenOverlaps'),
    isRunning: form.has('isRunning'),
  };
}

/** @returns whether the person typed another start. */
export function isStartChanged({
  values,
  seen,
}: Pick<ISentDowntimeForm, 'values' | 'seen'>): boolean {
  return startNames.some((name) => values[name] !== seen[name]);
}

/**
 * Puts what the person changed over what the page has by now (F50, design part 1 §4.2), so that sending the form again takes
 * back nobody else's change.
 *
 * @param sent - the form.
 * @param present - the values of the downtime as it is now.
 * @returns the values to show.
 */
export function rebaseDowntimeValues(
  sent: ISentDowntimeForm,
  present: IDowntimeValues,
): IDowntimeValues {
  const { values, seen } = sent;
  const start = isStartChanged(sent) ? values : present;
  const pick = (name: keyof IDowntimeValues): string =>
    values[name] === seen[name] ? present[name] : values[name];
  return {
    ...{ startDate: start.startDate, startTime: start.startTime, which: start.which },
    ...{ length: pick('length'), name: pick('name'), parts: pick('parts') },
    ...{ message: pick('message'), isStarting: pick('isStarting') },
    ...{ isEnding: pick('isEnding'), isReleasing: pick('isReleasing') },
    ...mapTellValues(pick),
  };
}

/** @returns the ids in the page's order, with a space between them. */
function toParts(components: readonly IComponent[], ids: ReadonlySet<string>): string {
  return components
    .filter(({ id }) => ids.has(id))
    .map(({ id }) => id)
    .join(' ');
}

function readSeenValues(form: FormData): IDowntimeValues {
  const read = (name: keyof IDowntimeValues): string =>
    readText(form, toSeenField(name)).replaceAll('\r\n', '\n');
  return {
    ...{ startDate: read('startDate'), startTime: read('startTime'), which: read('which') },
    ...{ length: read('length'), name: read('name'), parts: read('parts') },
    ...{ message: read('message'), isStarting: read('isStarting') },
    ...{ isEnding: read('isEnding'), isReleasing: read('isReleasing') },
    ...mapTellValues(read),
  };
}
