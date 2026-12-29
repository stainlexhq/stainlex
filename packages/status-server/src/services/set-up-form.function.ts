import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { setUpWords } from '../constants/set-up-words.constant.js';
import type { ISetUpReading } from '../interfaces/i-set-up-reading.js';
import { readText } from './sent-form.function.js';
import { listTimeZones } from './time-zones.function.js';

const { errors: errorWords } = setUpWords;

/** How much of a name that is too long an error repeats, for the person to find it in the list. */
const shownStartLength = 30;

/**
 * Reads the sent set-up form (F50, design part 1 §0.1).
 *
 * @param form - the form.
 * @returns the page it asks for, the form as it was filled in, and what is wrong with it.
 */
export function readSetUpForm(form: FormData): ISetUpReading {
  const [name, components, timeZone] = [
    readText(form, 'name'),
    readText(form, 'components'),
    readText(form, 'timeZone'),
  ];
  const componentNames = components
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const values = Object.entries({ name, components, timeZone });
  const errors = [
    ['name', findNameError(name)],
    ['components', findComponentsError(componentNames)],
    ['timeZone', listTimeZones('UTC').includes(timeZone) ? null : errorWords.timeZoneMissing],
  ].filter((entry): entry is [string, string] => entry[1] !== null);
  return {
    typed: { values: new Map(values), errors: new Map(errors) },
    page: { name, timeZone, componentNames },
  };
}

function findNameError(name: string): string | null {
  if (name === '') {
    return errorWords.nameMissing;
  }
  return name.length > componentTextLimits.name ? errorWords.nameTooLong : null;
}

function findComponentsError(names: readonly string[]): string | null {
  if (names.length === 0) {
    return errorWords.componentsMissing;
  }
  const longName = names.find((name) => name.length > componentTextLimits.name);
  return longName === undefined
    ? null
    : errorWords.componentTooLong(longName.slice(0, shownStartLength));
}
