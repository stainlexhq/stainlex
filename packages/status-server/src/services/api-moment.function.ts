import type { LocalTimeService } from '@stainlex/status';

import type { IJsonObject } from '../interfaces/i-json-value.js';
import { readApiText } from './api-body.function.js';
import { createApiRefusal } from './api-refusal.function.js';

const momentPattern =
  /^(\d{4}-\d{2}-\d{2})[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:[Zz]|[+-]\d{2}:\d{2})$/;

/** @returns whether there is such a day: a `Date` takes 30 February for 2 March. */
function isDay(text: string): boolean {
  const atMs = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(atMs) && new Date(atMs).toISOString().startsWith(text);
}

/**
 * Reads a time: the format `date-time` of the [REST API reference](https://developer.statuspage.io/) (retrieved
 * 2026-12-29).
 *
 * @param part - the object it is in.
 * @param name - the key.
 * @returns the moment, in milliseconds since 1970; `undefined` when it was not sent, or is empty.
 * @throws {RequestRefusedException} 422 for anything else. A time without an offset is refused too: which zone was meant
 *   would be a guess, and planned downtime at the wrong hour its result.
 */
export function readApiMoment(part: IJsonObject, name: string): number | undefined {
  const text = readApiText(part, name) ?? undefined;
  if (text === undefined) {
    return undefined;
  }
  const day = momentPattern.exec(text)?.[1];
  const atMs = Date.parse(text.replace(' ', 'T').toUpperCase());
  if (day === undefined || !isDay(day) || Number.isNaN(atMs)) {
    throw createApiRefusal(
      422,
      `Nothing was saved, because \`${name}\` must be a time with its offset, such as 2027-01-10T22:00:00Z or 2027-01-10T22:00:00+01:00.`,
    );
  }
  return atMs;
}

/**
 * Reads `backfill_date`, which the reference calls a timestamp and gives no format for. UNCONFIRMED: that a day alone is
 * taken too, and means its beginning in the page's zone.
 *
 * @param part - the object it is in.
 * @param timeZone - the page's zone.
 * @param localTimes - knows when a day begins there.
 * @returns the moment; `undefined` when it was not sent, or is empty.
 * @throws {RequestRefusedException} 422 for anything else.
 */
export function readBackfillDate(
  part: IJsonObject,
  timeZone: string,
  localTimes: LocalTimeService,
): number | undefined {
  const text = readApiText(part, 'backfill_date') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !isDay(text)) {
    return readApiMoment(part, 'backfill_date');
  }
  const { moment } = localTimes.readTime(`${text}T00:00`, timeZone);
  return moment === null ? undefined : Date.parse(moment);
}
