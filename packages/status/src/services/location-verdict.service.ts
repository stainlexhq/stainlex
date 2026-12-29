import {
  type IStatusFeed,
  type IStatusFeedCheck,
  StatusFeedState,
  statusFeedLetters,
} from '@stainlex/monitor';

import { checkRules } from '../constants/check-rules.constant.js';
import type { ICheckPasses } from '../interfaces/i-check-passes.js';
import type { ICheckRule } from '../interfaces/i-check-rule.js';
import type { IFailureStreak } from '../interfaces/i-failure-streak.js';
import type { ILocationVerdict } from '../interfaces/i-location-verdict.js';

const passLetter = statusFeedLetters[StatusFeedState.passing];
const slowLetter = statusFeedLetters[StatusFeedState.slow];

/** The letters of runs that say nothing about the service. */
const silentLetters = new Set([
  statusFeedLetters[StatusFeedState.skipped],
  statusFeedLetters[StatusFeedState.notRun],
]);

/** The letters of the runs that count, newest last. */
function listCountedLetters({ recent }: IStatusFeedCheck): string[] {
  return [...recent].filter((letter) => !silentLetters.has(letter));
}

/** How many passes stand after each streak of failures that the letters show, the newest first. */
function countPassesAfterFailures(letters: readonly string[]): number[] {
  const counts: number[] = [];
  let passCount = 0;
  let hasFailed = false;
  for (const letter of letters) {
    if (letter === passLetter) {
      passCount += 1;
      continue;
    }
    if (hasFailed && passCount > 0) counts.unshift(passCount);
    hasFailed = true;
    passCount = 0;
  }
  if (hasFailed && passCount > 0) counts.unshift(passCount);
  return counts;
}

/**
 * Judges a check by what one location's feed says of it (F50, design part 2 §6.4).
 *
 * @remarks
 * Pure, and without a memory: the feed has the last ten results and when each outage began and ended. Failures count for as
 * long as the check has not been clear since: a failure that is over, five minutes and two passes ago, confirms nothing.
 */
export class LocationVerdictService {
  /**
   * @param feed - the location's feed.
   * @param checkName - the check, which the feed has, and which has run.
   * @param check - what the feed says of it.
   * @param rule - the time, and the component's waiting times.
   * @returns the verdict; `null` when none of the last ten runs says anything about the service.
   */
  judge(
    feed: IStatusFeed,
    checkName: string,
    check: IStatusFeedCheck,
    rule: ICheckRule,
  ): ILocationVerdict | null {
    const letters = listCountedLetters(check);
    const newest = letters.at(-1);
    if (newest === undefined || check.lastRunAt === null) return null;
    const isFailingNow = newest !== passLetter;
    const newestAtMs = Date.parse(check.lastRunAt);
    const streaks = this.listStreaks(feed, checkName, check, isFailingNow);
    const current = this.selectCurrent(streaks, letters, check, rule);
    const failures = this.listFailures(letters, current);
    const isUnbroken = current.some((streak) =>
      this.isLongEnough(streak, newestAtMs, check.intervalMs, rule.confirmMs),
    );
    return {
      isFailingNow,
      isUnbroken,
      isConfirmed: isUnbroken || failures.length >= checkRules.failuresInRecent,
      isSlowOnly: failures.length > 0 && failures.every((letter) => letter === slowLetter),
      failingSince: current.at(-1)?.startedAtMs ?? null,
      passes: isFailingNow ? null : this.describePasses(letters, streaks[0], newestAtMs, check),
    };
  }

  /** The passes since the newest streak of failures. */
  private describePasses(
    letters: readonly string[],
    lastStreak: IFailureStreak | undefined,
    newestAtMs: number,
    { intervalMs }: IStatusFeedCheck,
  ): ICheckPasses {
    return {
      startedAtMs: lastStreak?.endedAtMs ?? null,
      count: letters.length - 1 - letters.findLastIndex((letter) => letter !== passLetter),
      newestAtMs,
      intervalMs,
    };
  }

  /**
   * The check's streaks of failures, the newest first. A monitor that lost its state has a gap in its outages; the newest
   * run then decides whether a streak lasts, and since when.
   */
  private listStreaks(
    { outages }: IStatusFeed,
    checkName: string,
    { since, runsInState }: IStatusFeedCheck,
    isFailingNow: boolean,
  ): IFailureStreak[] {
    const sinceMs = Date.parse(since);
    const streaks = outages
      .filter(({ check }) => check === checkName)
      .map(({ startedAt, endedAt, failedRuns }) => ({
        startedAtMs: Date.parse(startedAt),
        endedAtMs: endedAt === null ? null : Date.parse(endedAt),
        failedRuns,
      }))
      .sort((left, right) => right.startedAtMs - left.startedAtMs);
    const [newest] = streaks;
    if (isFailingNow && newest?.endedAtMs !== null) {
      return [{ startedAtMs: sinceMs, endedAtMs: null, failedRuns: runsInState }, ...streaks];
    }
    return isFailingNow
      ? streaks
      : streaks.map((streak) => ({ ...streak, endedAtMs: streak.endedAtMs ?? sinceMs }));
  }

  /** The streaks since the check was last clear, the newest first. */
  private selectCurrent(
    streaks: readonly IFailureStreak[],
    letters: readonly string[],
    { intervalMs, recent }: IStatusFeedCheck,
    { nowMs, clearMs }: ICheckRule,
  ): IFailureStreak[] {
    const passCounts = countPassesAfterFailures(letters);
    const silentCount = recent.length - letters.length;
    const current: IFailureStreak[] = [];
    let passesUntilMs = nowMs;
    for (const streak of streaks) {
      if (streak.endedAtMs !== null) {
        const passedMs = passesUntilMs - streak.endedAtMs;
        // The letters end after ten runs. What was before them is worked out from the times.
        const passCount =
          passCounts.shift() ?? Math.round(passedMs / (intervalMs ?? clearMs)) - silentCount;
        if (passedMs >= clearMs && passCount >= checkRules.clearPasses) break;
      }
      current.push(streak);
      passesUntilMs = streak.startedAtMs;
    }
    return current;
  }

  /** The letters of the failures that belong to some streaks: the newest ones. */
  private listFailures(letters: readonly string[], streaks: readonly IFailureStreak[]): string[] {
    const failedRuns = streaks.reduce((sum, streak) => sum + streak.failedRuns, 0);
    const failures = letters.filter((letter) => letter !== passLetter);
    return failures.slice(Math.max(0, failures.length - failedRuns));
  }

  /**
   * Whether the first and the last failure of a streak are far enough apart. The feed does not say when the last failure of
   * a streak was that is over, so it is taken as early as it can have been.
   */
  private isLongEnough(
    { startedAtMs, endedAtMs, failedRuns }: IFailureStreak,
    newestAtMs: number,
    intervalMs: number | null,
    confirmMs: number,
  ): boolean {
    if (failedRuns < checkRules.failuresInRow) return false;
    if (endedAtMs === null) return newestAtMs - startedAtMs >= confirmMs;
    const evenlySpreadMs = ((endedAtMs - startedAtMs) * (failedRuns - 1)) / failedRuns;
    const byIntervalMs = (intervalMs ?? Infinity) * (failedRuns - 1);
    return Math.min(evenlySpreadMs, byIntervalMs) >= confirmMs;
  }
}
