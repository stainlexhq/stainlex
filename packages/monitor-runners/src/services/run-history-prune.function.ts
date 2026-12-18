import { toFailureLocationPrefix, toRunDayPrefix } from '@stainlex/monitor';

import type { IRunHistoryPrunePolicy } from '../interfaces/i-run-history-prune-policy.js';

/** A stored failure detail's key suffix. */
const detailSuffix = '.json';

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
  const failurePrefix = toFailureLocationPrefix(location);
  const detailsByCheck = new Map<string, string[]>();
  for (const key of failureKeys.filter((candidate) => candidate.endsWith(detailSuffix))) {
    const check = key.slice(failurePrefix.length).split('/')[0] ?? '';
    detailsByCheck.set(check, [...(detailsByCheck.get(check) ?? []), key]);
  }
  const oldDetails = [...detailsByCheck.values()].flatMap((keys) =>
    keys.sort().slice(0, Math.max(0, keys.length - policy.failureDetailKept)),
  );
  return [...oldRuns, ...oldDetails];
}
