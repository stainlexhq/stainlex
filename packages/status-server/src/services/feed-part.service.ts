import { type IComponentSignal, LeaseName, StatusConfigPart } from '@stainlex/status';

import type { IFeedPartServices } from '../interfaces/i-feed-part-services.js';
import type { IFeedStoreRead } from '../interfaces/i-feed-read.js';
import type { IKeptFeed } from '../interfaces/i-kept-feed.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { readPage } from './read-page.function.js';

/**
 * Reads the monitor once a minute, works out what its checks say about each component, and prepares a draft of what fails
 * (F50, design part 2 §6.2 to §6.5).
 *
 * @remarks
 * A monitor that is silent is no failure of this part: the job is done, and the team is told. So the heartbeat, which says
 * that this server lives, goes on. Without `monitorHistory` it still runs, so that no state from before stays behind.
 */
export class FeedPartService implements ITickPart {
  readonly leaseName = LeaseName.feed;

  readonly configPart = StatusConfigPart.monitorHistory;

  /** @param services - what reads, keeps, judges, prepares and tells. */
  constructor(private readonly services: IFeedPartServices) {}

  /** Reads, judges, prepares the drafts and tells, once. Before the set-up there is no page, and nothing to do. */
  async run(): Promise<void> {
    const { reader, feeds, sources, signals: componentSignals } = this.services;
    const { drafts, draftAlerts } = this.services;
    const page = await readPage(reader);
    if (page === null) return;
    const reads = await feeds.readStores();
    const keptFeeds = await sources.keep(reads);
    const signals = await componentSignals.updateSignals(
      page.id,
      keptFeeds.map(({ feed }) => feed),
    );
    try {
      await drafts.followSignals(page.id, signals);
    } finally {
      await draftAlerts.tellTeam(page.id, signals);
      await this.tellTroubles(reads, keptFeeds, signals);
    }
  }

  /** Keeps nothing: the log and the team have it, and the states say `unknown` by themselves. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /** Tells the team what is wrong with the monitor itself. */
  private async tellTroubles(
    reads: readonly IFeedStoreRead[],
    keptFeeds: readonly IKeptFeed[],
    signals: readonly IComponentSignal[],
  ): Promise<void> {
    const { troubles, alerts } = this.services;
    const feedTroubles = troubles.listFeedTroubles(reads, keptFeeds);
    const checkTroubles = troubles.listCheckTroubles(signals);
    const silentChecks = troubles.listSilentChecks(signals);
    // While a store has no feed at all, a check that is not in the others may be in that one.
    const hasEveryFeed = reads.every(({ store }) => keptFeeds.some((kept) => kept.store === store));
    const isMonitored = reads.length > 0;
    await alerts.tellTroubles(
      this.configPart,
      isMonitored && hasEveryFeed ? [...feedTroubles, ...checkTroubles] : feedTroubles,
      hasEveryFeed ? silentChecks : [...silentChecks, ...checkTroubles],
    );
  }
}
