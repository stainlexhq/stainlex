import { parseStatusFeedText, toStatusFeedText } from '@stainlex/monitor';
import type { IStatusStatement, IStatusStore } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { IFeedStoreRead } from '../interfaces/i-feed-read.js';
import type { IFeedRow } from '../interfaces/i-feed-row.js';
import type { IKeptFeed } from '../interfaces/i-kept-feed.js';

/**
 * Keeps the last good feed of each location in the database (F50, design part 2 §6.2), so that a read that fails, a restart
 * and a second server lose nothing. How old a feed is, only its own time says.
 */
export class FeedSourceService {
  /**
   * @param store - holds the feeds, outside the page content.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly clock: IClock,
  ) {}

  /**
   * Lists the feeds that are kept.
   *
   * @returns the feeds by store and location; one that this release cannot read is left out.
   */
  async list(): Promise<IKeptFeed[]> {
    const rows = await this.store.reader.readAll<IFeedRow>({
      sql: 'SELECT store, location, feedJson FROM feedSource ORDER BY store, location',
      values: [],
    });
    return rows.flatMap(({ store, location, feedJson }) => {
      const { feed } = parseStatusFeedText(feedJson, location);
      return feed === null ? [] : [{ store, location, feed }];
    });
  }

  /**
   * Keeps what was read. A location whose feed was deleted is forgotten, and so is a store that `status.yml` does not name
   * any more; a store that could not be asked keeps its feeds.
   *
   * @param reads - what came of reading every store.
   * @returns the feeds that are kept now.
   */
  async keep(reads: readonly IFeedStoreRead[]): Promise<IKeptFeed[]> {
    const kept = await this.list();
    const readFeeds = reads.flatMap(({ store, feeds }) =>
      (feeds ?? []).flatMap(({ location, feed }) =>
        feed === null ? [] : [{ store, location, feed }],
      ),
    );
    const newFeeds = readFeeds.filter(
      ({ store, location, feed }) =>
        kept.find((one) => one.store === store && one.location === location)?.feed.writtenAt !==
        feed.writtenAt,
    );
    const goneFeeds = kept.filter((feed) => this.isGone(feed, reads));
    if (newFeeds.length === 0 && goneFeeds.length === 0) return kept;
    await this.store.outsideWrites.write([
      ...newFeeds.map((feed) => this.toUpsert(feed)),
      ...goneFeeds.map(({ store, location }) => ({
        sql: 'DELETE FROM feedSource WHERE store = ?1 AND location = ?2',
        values: [store, location],
      })),
    ]);
    return this.list();
  }

  private isGone({ store, location }: IKeptFeed, reads: readonly IFeedStoreRead[]): boolean {
    const read = reads.find((one) => one.store === store);
    if (read === undefined) return true;
    return read.feeds !== null && !read.feeds.some((feed) => feed.location === location);
  }

  private toUpsert({ store, location, feed }: IKeptFeed): IStatusStatement {
    return {
      sql: `INSERT INTO feedSource (store, location, writtenAt, readAt, feedJson) VALUES (?1, ?2, ?3, ?4, ?5)
  ON CONFLICT (store, location) DO UPDATE SET
    writtenAt = excluded.writtenAt, readAt = excluded.readAt, feedJson = excluded.feedJson`,
      values: [
        ...[store, location, Date.parse(feed.writtenAt), this.clock.now().getTime()],
        toStatusFeedText(feed),
      ],
    };
  }
}
