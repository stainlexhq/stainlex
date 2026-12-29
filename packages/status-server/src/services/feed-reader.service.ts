import { parseStatusFeedText, toStatusFeedKey, toStatusFeedPrefix } from '@stainlex/monitor';
import type { IListedFile } from '@stainlex/status';

import { feedLimits } from '../constants/feed-limits.constant.js';
import { FeedReadTimedOutException } from '../exceptions/feed-read-timed-out.exception.js';
import type { IFeedRead, IFeedStoreRead } from '../interfaces/i-feed-read.js';
import type { IFeedStore } from '../interfaces/i-feed-store.js';
import { describeFailure } from './describe-failure.function.js';
import { withinTime } from './within-time.function.js';

const feedEnding = '.json';

/** Makes one call to a store, and waits for it only so long. */
function callStore<T>(call: Promise<T>): Promise<T> {
  return withinTime(call, feedLimits.callTimeoutMs, () => new FeedReadTimedOutException());
}

/**
 * Fetches the monitor's feeds (F50, design part 2 §6.2). It decides nothing about them.
 *
 * @remarks
 * It never rejects. What a store gives is bounded in time, in size and in number, because the store is somebody else's.
 */
export class FeedReaderService {
  /** @param stores - the stores of `monitorHistory`. */
  constructor(private readonly stores: readonly IFeedStore[]) {}

  /**
   * Reads every feed of every store, all at the same time.
   *
   * @returns one answer for each store, in the order of `status.yml`.
   */
  readStores(): Promise<IFeedStoreRead[]> {
    return Promise.all(this.stores.map((store) => this.readStore(store)));
  }

  private async readStore({ address, files }: IFeedStore): Promise<IFeedStoreRead> {
    try {
      const listed = await callStore(files.list(toStatusFeedPrefix()));
      const newestFirst = listed
        .filter(({ key }) => key.endsWith(feedEnding))
        .sort((left, right) => right.modifiedAt.getTime() - left.modifiedAt.getTime())
        .slice(0, feedLimits.maxLocations);
      const reads = await Promise.all(newestFirst.map((file) => this.readFeed(files, file)));
      const feeds = reads.filter((read) => read !== null);
      return { store: address, feeds, problem: null };
    } catch (error) {
      return { store: address, feeds: null, problem: describeFailure(error) };
    }
  }

  /** Reads one feed; `null` when it was deleted since the listing. */
  private async readFeed(
    files: IFeedStore['files'],
    { key, sizeBytes }: IListedFile,
  ): Promise<IFeedRead | null> {
    const location = key.slice(toStatusFeedPrefix().length, -feedEnding.length);
    const refuse = (problem: string): IFeedRead => ({ location, feed: null, problem });
    if (sizeBytes > feedLimits.maxFeedBytes) {
      return refuse('it is larger than 1 MB');
    }
    try {
      const file = await callStore(files.read(toStatusFeedKey(location)));
      if (file === null) return null;
      const { feed, problem } = parseStatusFeedText(file.text, location);
      return { location, feed, problem };
    } catch (error) {
      return refuse(describeFailure(error));
    }
  }
}
