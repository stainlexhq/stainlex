import { toCheckDayPrefix, toFailureLocationPrefix, toRunDayPrefix } from '@stainlex/monitor';

import type { IRunHistoryPrunePolicy } from '../interfaces/i-run-history-prune-policy.js';

/** A stored history object's key suffix. */
const jsonSuffix = '.json';

/**
 * Picks the history keys of one location that `prune` deletes (F48 M17, design §4.6), from the flat key lists an
 * object store gives.
 *
 * @param runKeys - every key under `toRunDayPrefix(location)`.
 * @param failureKeys - every key under `toFailureLocationPrefix(location)`.
 * @param location - the location.
 * @param policy - the oldest day and the failure details per check to keep.
 * @returns the run records of days before `before`, and each check's failure details beyond its newest
 *   `failureDetailKept`; the summary is never among them.
 */
export function selectStaleHistoryKeys(
  runKeys: string[],
  failureKeys: string[],
  location: string,
  policy: IRunHistoryPrunePolicy,
): string[] {
  const dayPrefix = toRunDayPrefix(location);
  const oldRuns = runKeys.filter(
    (key) => (key.slice(dayPrefix.length).split('/')[0] ?? '') < policy.before,
  );
  const oldDetails = selectKeysBeyondKept(
    failureKeys,
    toFailureLocationPrefix(location),
    policy.failureDetailKept,
  );
  return [...oldRuns, ...oldDetails];
}

/**
 * Picks the daily files of one location that `prune` deletes (F50, appendix 2 §G).
 *
 * @param dayKeys - every key under `toCheckDayPrefix(location)`, each file named by its UTC day.
 * @param location - the location.
 * @param daysBefore - the oldest UTC day kept, `yyyy-mm-dd`.
 * @returns the keys of the days before it.
 */
export function selectStaleDayKeys(
  dayKeys: string[],
  location: string,
  daysBefore: string,
): string[] {
  const prefix = toCheckDayPrefix(location);
  return dayKeys.filter((key) => key.slice(prefix.length) < daysBefore);
}

/**
 * Picks the keys beyond the newest `kept` in each folder directly under a prefix (F48 M17, design §4.6): a check's
 * older failure details, or its older quorum claims, whose names both sort oldest first.
 *
 * @param keys - every key under `prefix`.
 * @param prefix - the prefix whose folders are counted apart, ending in `/`.
 * @param kept - how many of the newest to keep per folder.
 * @returns the older keys of each folder; never the newest `kept`.
 */
export function selectKeysBeyondKept(keys: string[], prefix: string, kept: number): string[] {
  const keysByFolder = new Map<string, string[]>();
  for (const key of keys.filter((candidate) => candidate.endsWith(jsonSuffix))) {
    const folder = key.slice(prefix.length).split('/')[0] ?? '';
    keysByFolder.set(folder, [...(keysByFolder.get(folder) ?? []), key]);
  }
  return [...keysByFolder.values()].flatMap((folderKeys) =>
    folderKeys.sort().slice(0, Math.max(0, folderKeys.length - kept)),
  );
}
