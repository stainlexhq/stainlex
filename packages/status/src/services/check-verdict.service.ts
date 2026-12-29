import {
  type IStatusFeed,
  type IStatusFeedCheck,
  StatusFeedState,
  statusFeedLetters,
} from '@stainlex/monitor';

import { CheckProblem } from '../enums/check-problem.enum.js';
import type { ICheckPasses } from '../interfaces/i-check-passes.js';
import type { ICheckRule } from '../interfaces/i-check-rule.js';
import type { ICheckVerdict } from '../interfaces/i-check-verdict.js';
import type { ILocationVerdict } from '../interfaces/i-location-verdict.js';
import { LocationVerdictService } from './location-verdict.service.js';
import { isFeedQuiet, isOverdue } from './quiet-time.function.js';

/** The problems of the locations, the one that says most first. */
const problemsFromFirst: readonly CheckProblem[] = [
  CheckProblem.skipped,
  CheckProblem.overdue,
  CheckProblem.feedQuiet,
];

/** The newest run that was not cut off could not run, however many were cut off after it. */
const skippedPattern = new RegExp(
  `${statusFeedLetters[StatusFeedState.skipped]}${statusFeedLetters[StatusFeedState.notRun]}*$`,
);

/** What a check says that cannot be judged. */
const nothingSaid: Omit<ICheckVerdict, 'checkName' | 'problem'> = {
  isKnown: false,
  isFailingNow: false,
  isConfirmed: false,
  isUnbroken: false,
  isSlowOnly: false,
  failingSince: null,
  passes: null,
};

/**
 * Judges a check over all locations by the monitor's own quorum (F50, design part 2 §6.3).
 *
 * @remarks
 * Pure. A location whose feed is quiet, or where the check cannot run, has no vote. So a monitor that dies takes nothing
 * down: at worst nobody is left to say anything.
 */
export class CheckVerdictService {
  private readonly locations = new LocationVerdictService();

  /**
   * @param checkName - the check.
   * @param feeds - the last feed of each location, quiet ones included.
   * @param rule - the time, and the component's waiting times.
   * @returns what the check says.
   */
  judge(checkName: string, feeds: readonly IStatusFeed[], rule: ICheckRule): ICheckVerdict {
    const votes: ILocationVerdict[] = [];
    const problems = new Set<CheckProblem>();
    let neededCount = 1;
    for (const feed of feeds) {
      const check = Object.hasOwn(feed.checks, checkName) ? feed.checks[checkName] : undefined;
      if (check === undefined) continue;
      const vote = this.judgeLocation(feed, checkName, check, rule);
      if (typeof vote === 'string') {
        problems.add(vote);
        continue;
      }
      votes.push(vote);
      // While a new setting spreads over the locations, the higher number raises fewer false alarms.
      neededCount = Math.max(neededCount, feed.minFailingLocations);
    }
    return votes.length === 0
      ? { checkName, ...nothingSaid, problem: this.selectProblem(problems) }
      : { checkName, ...this.countVotes(votes, neededCount), problem: null };
  }

  /** The problem that says most; without any, no feed has the check. */
  private selectProblem(problems: ReadonlySet<CheckProblem>): CheckProblem {
    return problemsFromFirst.find((problem) => problems.has(problem)) ?? CheckProblem.missing;
  }

  /** What one location says; or why it says nothing. */
  private judgeLocation(
    feed: IStatusFeed,
    checkName: string,
    check: IStatusFeedCheck,
    rule: ICheckRule,
  ): ILocationVerdict | CheckProblem {
    if (isFeedQuiet(feed, rule.nowMs)) return CheckProblem.feedQuiet;
    if (skippedPattern.test(check.recent)) return CheckProblem.skipped;
    const { lastRunAt, intervalMs, nextRunBy } = check;
    if (lastRunAt === null) return CheckProblem.overdue;
    const news = { atMs: Date.parse(lastRunAt), intervalMs, nextRunBy };
    if (isOverdue(news, rule.nowMs)) return CheckProblem.overdue;
    return this.locations.judge(feed, checkName, check, rule) ?? CheckProblem.overdue;
  }

  /** Puts the locations together: whatever is true of the check is true of as many of them as the monitor asks for. */
  private countVotes(
    votes: readonly ILocationVerdict[],
    neededCount: number,
  ): Omit<ICheckVerdict, 'checkName' | 'problem'> {
    const isEnough = (count: number): boolean => count >= neededCount;
    const failingCount = votes.filter(({ isFailingNow }) => isFailingNow).length;
    const confirmed = votes.filter(({ isConfirmed }) => isConfirmed);
    const starts = (isEnough(confirmed.length) ? confirmed : votes)
      .flatMap(({ failingSince }) => (failingSince === null ? [] : [failingSince]))
      .sort((left, right) => left - right);
    const isFailingNow = isEnough(failingCount);
    return {
      isKnown: isFailingNow || failingCount < votes.length,
      isFailingNow,
      isConfirmed: isEnough(confirmed.length),
      isUnbroken: isEnough(confirmed.filter(({ isUnbroken }) => isUnbroken).length),
      isSlowOnly:
        confirmed.length > 0 && !isEnough(confirmed.filter(({ isSlowOnly }) => !isSlowOnly).length),
      failingSince: starts[neededCount - 1] ?? null,
      passes: isFailingNow ? null : this.selectPasses(votes, neededCount - failingCount),
    };
  }

  /**
   * The passes of the location with which the check began to pass: when it recovered, too few were left that fail.
   *
   * @param votes - the locations.
   * @param recoveringCount - how many of those that pass would have to fail for the check to fail.
   */
  private selectPasses(
    votes: readonly ILocationVerdict[],
    recoveringCount: number,
  ): ICheckPasses | null {
    const newestFirst = votes
      .flatMap(({ passes }) => (passes === null ? [] : [passes]))
      .sort((left, right) => (right.startedAtMs ?? 0) - (left.startedAtMs ?? 0));
    const deciding = newestFirst[recoveringCount - 1];
    if (deciding !== undefined) return deciding;
    // So many never failed together. What is left is how often the check has passed.
    const [first] = newestFirst;
    return first === undefined ? null : { ...first, startedAtMs: null };
  }
}
