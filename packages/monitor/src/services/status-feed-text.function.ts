import {
  statusFeedLetters,
  statusFeedRecentKept,
  statusFeedSchemaVersion,
} from '../constants/status-feed.constant.js';
import { StatusFeedState } from '../enums/status-feed-state.enum.js';
import type { IStatusFeed } from '../interfaces/i-status-feed.js';
import type { IStatusFeedRead } from '../interfaces/i-status-feed-read.js';

/** The letters of at most the newest ten runs, one at least. */
const recentPattern = new RegExp(
  `^[${Object.values(statusFeedLetters).join('')}]{1,${statusFeedRecentKept}}$`,
);

/** Whether a value is an instant `Date` can read. */
const isInstant = (value: unknown): boolean =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));

/** Whether a value is a whole number from 1. */
const isCount = (value: unknown): boolean => Number.isInteger(value) && Number(value) >= 1;

const isText = (value: unknown): boolean => typeof value === 'string';

const isBoolean = (value: unknown): boolean => typeof value === 'boolean';

const isNullOr =
  (isValid: (value: unknown) => boolean) =>
  (value: unknown): boolean =>
    value === null || isValid(value);

/** Whether a field is left out, as in a feed from before it was added, or valid. */
const isAbsentOr =
  (isValid: (value: unknown) => boolean) =>
  (value: unknown): boolean =>
    value === undefined || isValid(value);

/** Whether a value is an object whose named fields all hold what they must. */
function hasFields(
  value: unknown,
  rules: Readonly<Record<string, (field: unknown) => boolean>>,
): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.entries(rules).every(([key, isValid]) => isValid(Reflect.get(value, key)))
  );
}

const isFeedCheck = (value: unknown): boolean =>
  hasFields(value, {
    state: (state) => Object.values<unknown>(StatusFeedState).includes(state),
    since: isInstant,
    runsInState: isCount,
    lastRunAt: isNullOr(isInstant),
    intervalMs: isNullOr(isCount),
    nextRunBy: isAbsentOr(isInstant),
    recent: (recent) => typeof recent === 'string' && recentPattern.test(recent),
  });

const isFeedOutage = (value: unknown): boolean =>
  hasFields(value, {
    check: isText,
    startedAt: isInstant,
    endedAt: isNullOr(isInstant),
    failedRuns: isCount,
    isSlowOnly: isBoolean,
  });

const isFeedChecks = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(isFeedCheck);

/** Whether a parsed document is a feed of the version this one reads. */
function isStatusFeed(document: unknown): document is IStatusFeed {
  return hasFields(document, {
    schemaVersion: (version) => version === statusFeedSchemaVersion,
    location: isText,
    runId: isText,
    writtenAt: isInstant,
    nextRunBy: isAbsentOr(isInstant),
    isRunFinished: isBoolean,
    minFailingLocations: isCount,
    hosts: (hosts) => Array.isArray(hosts) && hosts.every(isText),
    checks: isFeedChecks,
    outages: (outages) => Array.isArray(outages) && outages.every(isFeedOutage),
  });
}

/** The version of a document that says it is newer than this one reads; `null` for any other. */
function readNewerVersion(document: unknown): number | null {
  const version: unknown =
    typeof document === 'object' && document !== null
      ? Reflect.get(document, 'schemaVersion')
      : null;
  return typeof version === 'number' && version > statusFeedSchemaVersion ? version : null;
}

/** What a feed that cannot be used reads as. */
const refuse = (problem: string): IStatusFeedRead => ({
  feed: null,
  problem,
  isAccessFailure: false,
});

/**
 * Writes the status feed as the bytes every store keeps (F50, appendix 2 §G).
 *
 * @param feed - the feed.
 * @returns the JSON on one line, as it is read each minute, ending in one line feed.
 */
export function toStatusFeedText(feed: IStatusFeed): string {
  return `${JSON.stringify(feed)}\n`;
}

/**
 * Reads the text of a stored status feed (F50, appendix 2 §G).
 *
 * @param text - the stored text.
 * @param location - the location it was read for.
 * @returns the feed with no problem, or `null` with the problem: a newer schema version is refused by its number, and
 *   no problem quotes the text. `isAccessFailure` is always `false`.
 */
export function parseStatusFeedText(text: string, location: string): IStatusFeedRead {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return refuse('it is not valid JSON');
  }
  const newerVersion = readNewerVersion(document);
  if (newerVersion !== null) {
    return refuse(
      `it has schema version ${newerVersion}, and this stainlex reads version ${statusFeedSchemaVersion}: update stainlex here`,
    );
  }
  if (!isStatusFeed(document)) {
    return refuse('it does not match the status feed format');
  }
  return document.location === location
    ? { feed: document, problem: null, isAccessFailure: false }
    : refuse(`it is the status feed of another location, ${document.location}`);
}
