import { checkDaySchemaVersion } from '../constants/check-day.constant.js';
import { historyLatencyBucketBoundsMs } from '../constants/run-history.constant.js';
import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { ICheckDayRead } from '../interfaces/i-check-day-read.js';

/** Whether a value is a whole number from 0. */
const isCount = (value: unknown): boolean => Number.isInteger(value) && Number(value) >= 0;

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a value holds a check's counts and its latency buckets. */
function isCheckDayFigures(value: unknown): boolean {
  if (!isObject(value)) {
    return false;
  }
  const buckets: unknown = Reflect.get(value, 'latencyBuckets');
  return (
    ['passed', 'failed', 'skipped', 'missed'].every((key) => isCount(Reflect.get(value, key))) &&
    Array.isArray(buckets) &&
    buckets.length === historyLatencyBucketBoundsMs.length + 1 &&
    buckets.every(isCount)
  );
}

const isCountedRun = (value: unknown): boolean =>
  isObject(value) &&
  typeof Reflect.get(value, 'runId') === 'string' &&
  isCount(Reflect.get(value, 'write'));

/** Whether a parsed document is a day of the version this one reads. */
function isCheckDay(document: unknown): document is ICheckDay {
  if (!isObject(document) || Reflect.get(document, 'schemaVersion') !== checkDaySchemaVersion) {
    return false;
  }
  const countedRuns: unknown = Reflect.get(document, 'countedRuns');
  const checks: unknown = Reflect.get(document, 'checks');
  const movedFrom: unknown = Reflect.get(document, 'movedFromSummaryAt');
  return (
    Array.isArray(countedRuns) &&
    countedRuns.every(isCountedRun) &&
    (movedFrom === undefined || typeof movedFrom === 'string') &&
    isObject(checks) &&
    Object.values(checks).every(isCheckDayFigures)
  );
}

/**
 * Writes a daily file as the bytes every file and object store keeps (F50, appendix 2 §G).
 *
 * @param day - the day.
 * @returns the JSON on one line, ending in one line feed.
 */
export function toCheckDayText(day: ICheckDay): string {
  return `${JSON.stringify(day)}\n`;
}

/**
 * Reads the text of a daily file (F50, appendix 2 §G).
 *
 * @param text - the stored text.
 * @param date - the UTC day it was read for, `yyyy-mm-dd`.
 * @param revision - the store's version of the text.
 * @returns the day with no problem, or `null` with the problem, which never quotes the text. A day a newer stainlex wrote
 *   is an access failure, so that this one leaves it as it is.
 */
export function parseCheckDayText(
  text: string,
  date: string,
  revision: string | null,
): ICheckDayRead {
  const refuse = (problem: string, isAccessFailure = false): ICheckDayRead => ({
    date,
    day: null,
    problem,
    revision,
    isAccessFailure,
  });
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return refuse('it is not valid JSON');
  }
  const version: unknown = isObject(document) ? Reflect.get(document, 'schemaVersion') : null;
  if (typeof version === 'number' && version > checkDaySchemaVersion) {
    return refuse(
      `it has schema version ${version}, and this stainlex reads version ${checkDaySchemaVersion}: update stainlex here`,
      true,
    );
  }
  return isCheckDay(document)
    ? { date, day: document, problem: null, revision, isAccessFailure: false }
    : refuse('it does not match the daily file format');
}
