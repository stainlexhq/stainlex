import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { parseStatusFeedText, toStatusFeedKey } from '@stainlex/monitor';
import type { IClock } from '@stainlex/writer-kit';

import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { IDoctorStore } from '../interfaces/i-doctor-store.js';
import type { IFeedStoreRead } from '../interfaces/i-feed-read.js';
import { toCredentialFindings } from './doctor-credentials.function.js';
import type { DoctorRequestService } from './doctor-request.service.js';
import { FeedReaderService } from './feed-reader.service.js';
import { FeedTroubleService } from './feed-trouble.service.js';

const { error, note, warning } = DiagnosticSeverity;

/** The checks of `status doctor` about the monitor's feed: that it is there, new, and closed to strangers (F50, part 3 §16.1). */
export class DoctorFeedService implements IDoctorPart {
  private readonly reads = new Map<IDoctorStore, Promise<IFeedStoreRead>>();

  /**
   * @param options - the stores of the monitor's history.
   * @param requests - tries to read a feed without a key.
   * @param clock - says how old a feed is.
   */
  constructor(
    private readonly options: IDoctorOptions,
    private readonly requests: DoctorRequestService,
    private readonly clock: IClock,
  ) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { monitorHistory } = this.options.stores;
    const { feed, openFeed } = doctorWords;
    if (monitorHistory.length === 0) {
      return [];
    }
    return [
      ...monitorHistory.map((store) => ({
        name: feed.name(store.address),
        failure: { code: 'Status/FeedQuiet', severity: warning, nextStep: feed.nextStep },
        run: () => this.checkFeed(store),
      })),
      {
        name: openFeed.name,
        failure: { code: 'Status/CheckNotMade', severity: note, nextStep: openFeed.nextStep },
        run: () => this.checkOpenness(),
      },
    ];
  }

  /** @returns the hosts that the monitors call, sorted; none when no feed can be read. */
  async listHosts(): Promise<string[]> {
    const reads = await Promise.all(
      this.options.stores.monitorHistory.map((store) => this.readStore(store)),
    );
    const hosts = reads.flatMap(({ feeds }) =>
      (feeds ?? []).flatMap(({ feed }) => feed?.hosts ?? []),
    );
    return [...new Set(hosts)].sort();
  }

  /** Reads the feeds of a store once for all the checks. Like the reader, it never rejects. */
  private readStore(store: IDoctorStore): Promise<IFeedStoreRead> {
    const known = this.reads.get(store);
    if (known !== undefined) {
      return known;
    }
    const { address } = store;
    const { findings, isUsable } = toCredentialFindings(store.checkCredentials());
    const read = isUsable
      ? new FeedReaderService([{ address, files: store.open() }])
          .readStores()
          .then(([first]) => first ?? { store: address, feeds: [], problem: null })
      : Promise.resolve({ store: address, feeds: null, problem: findings[0]?.problem ?? null });
    this.reads.set(store, read);
    return read;
  }

  private async checkFeed(store: IDoctorStore): Promise<IDoctorFinding[]> {
    const { findings, isUsable } = toCredentialFindings(store.checkCredentials());
    if (!isUsable) {
      return findings;
    }
    const { feed: words } = doctorWords;
    const read = await this.readStore(store);
    const feeds = read.feeds ?? [];
    const kept = feeds.flatMap(({ location, feed }) =>
      feed === null ? [] : [{ store: read.store, location, feed }],
    );
    const nextStep = read.problem === null ? words.quiet : words.nextStep;
    const troubles = new FeedTroubleService(this.clock).listFeedTroubles([read], kept);
    const unreadable = kept.length === 0 ? [] : feeds.filter(({ problem }) => problem !== null);
    return [
      ...findings,
      ...troubles.map(({ code, reason }) => ({
        ...{ code, severity: warning, problem: reason, nextStep },
      })),
      ...unreadable.map(({ location, problem }) => ({
        ...{ code: 'Status/FeedQuiet', severity: warning },
        ...words.location(location, problem ?? ''),
      })),
    ];
  }

  /**
   * Tries to read a feed of each store as a stranger: at the store's own web address, and at the public address. A page that
   * answers everything with its front page does not count, since what comes must be the feed itself.
   */
  private async checkOpenness(): Promise<IDoctorFinding[]> {
    const addresses = await Promise.all(
      this.options.stores.monitorHistory.map(async (store) => {
        const { feeds } = await this.readStore(store);
        const location = feeds?.find(({ feed }) => feed !== null)?.location;
        return location === undefined ? [] : this.listStrangerAddresses(store, location);
      }),
    );
    if (addresses.every((some) => some.length === 0)) {
      return [{ code: 'Status/CheckNotMade', severity: note, ...doctorWords.noFeed }];
    }
    const open = await Promise.all(addresses.flat().map((one) => this.isOpen(one)));
    return addresses
      .flat()
      .filter((_address, index) => open[index] === true)
      .map(([address]) => ({
        ...{ code: 'Status/HostsNotSeparate', severity: error },
        ...doctorWords.openFeed.open(address),
      }));
  }

  private listStrangerAddresses(
    store: IDoctorStore,
    location: string,
  ): Array<readonly [string, string]> {
    const key = toStatusFeedKey(location);
    const { publicUrl } = this.options.config;
    return [
      store.toKeylessAddress(key),
      publicUrl === undefined ? null : `${publicUrl.replace(/\/$/, '')}/${key}`,
    ].flatMap((address) => (address === null ? [] : [[address, location] as const]));
  }

  private async isOpen([address, location]: readonly [string, string]): Promise<boolean> {
    const { body, status } = await this.requests.open(address);
    return (
      status === 200 && parseStatusFeedText(new TextDecoder().decode(body), location).feed !== null
    );
  }
}
