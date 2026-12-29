import { CheckProblem, type IComponentSignal, isFeedQuiet } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { feedWords } from '../constants/feed-words.constant.js';
import type { IFeedStoreRead } from '../interfaces/i-feed-read.js';
import type { IKeptFeed } from '../interfaces/i-kept-feed.js';
import type { IPartTrouble } from '../interfaces/i-part-trouble.js';

/** @returns a store's address without its scheme, because an address with one is taken out of every message. */
function toStoreName(address: string): string {
  return address.replace(/^\w+:\/\//, '');
}

/** @returns an instant as the messages to the team write it. */
function formatInstant(atMs: number): string {
  return `${new Date(atMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** Finds what the team must know about the monitor (F50, design part 2 §6.2 and §6.3). */
export class FeedTroubleService {
  /** @param clock - the only source of now. */
  constructor(private readonly clock: IClock) {}

  /**
   * Lists the stores without a feed and the feeds that are quiet.
   *
   * @param reads - what came of reading every store.
   * @param keptFeeds - the last good feeds.
   * @returns the troubles; none when every store has news.
   */
  listFeedTroubles(
    reads: readonly IFeedStoreRead[],
    keptFeeds: readonly IKeptFeed[],
  ): IPartTrouble[] {
    const nowMs = this.clock.now().getTime();
    return reads.flatMap((read) => {
      const ownFeeds = keptFeeds.filter(({ store }) => store === read.store);
      return ownFeeds.length === 0
        ? [this.describeEmptyStore(read)]
        : ownFeeds
            .filter(({ feed }) => isFeedQuiet(feed, nowMs))
            .map((kept) => this.describeQuietFeed(kept, read, nowMs));
    });
  }

  /**
   * Lists the checks that watch a component and say nothing, although the monitor works.
   *
   * @param signals - what the checks say.
   * @returns the troubles, one for each check.
   */
  listCheckTroubles(signals: readonly IComponentSignal[]): IPartTrouble[] {
    const problems = new Map(
      signals.flatMap(({ verdicts }) =>
        verdicts.map(({ checkName, problem }) => [checkName, problem]),
      ),
    );
    return [...problems].flatMap(([checkName, problem]) =>
      problem === null || problem === CheckProblem.feedQuiet
        ? []
        : [
            {
              subject: feedWords.checkSubject(checkName),
              code: 'Status/CheckUnknown',
              reason: feedWords.checkProblems[problem],
            },
          ],
    );
  }

  /**
   * Lists the checks whose monitor is silent. Whatever the team was told about them can still be so.
   *
   * @param signals - what the checks say.
   * @returns the subjects of those checks.
   */
  listSilentChecks(signals: readonly IComponentSignal[]): Array<Pick<IPartTrouble, 'subject'>> {
    return signals.flatMap(({ verdicts }) =>
      verdicts
        .filter(({ problem }) => problem === CheckProblem.feedQuiet)
        .map(({ checkName }) => ({ subject: feedWords.checkSubject(checkName) })),
    );
  }

  private describeEmptyStore({ store, feeds, problem }: IFeedStoreRead): IPartTrouble {
    const reason = problem ?? feeds?.find((feed) => feed.problem !== null)?.problem ?? null;
    return {
      subject: feedWords.storeSubject(toStoreName(store)),
      code: 'Status/FeedQuiet',
      reason: reason === null ? feedWords.noFeed : feedWords.unreadable(reason),
    };
  }

  private describeQuietFeed(
    { store, location, feed }: IKeptFeed,
    { feeds, problem }: IFeedStoreRead,
    nowMs: number,
  ): IPartTrouble {
    const writtenAtMs = Date.parse(feed.writtenAt);
    const writtenAt = formatInstant(writtenAtMs);
    const silence =
      writtenAtMs > nowMs ? feedWords.clockAhead(writtenAt) : feedWords.quiet(writtenAt);
    const failure = problem ?? feeds?.find((read) => read.location === location)?.problem ?? null;
    return {
      subject: feedWords.locationSubject(location, toStoreName(store)),
      code: 'Status/FeedQuiet',
      reason: `${silence}${failure === null ? '' : feedWords.lastTry(failure)}`,
    };
  }
}
