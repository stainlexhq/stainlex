import {
  type IHttpRequester,
  type IMonitorHttpExchange,
  type IMonitorHttpRequest,
  toStatusFeedKey,
  toStatusFeedText,
} from '@stainlex/monitor';
import {
  drillRecordKey,
  type IStatusConfig,
  type IStatusReader,
  resolvePublishHeaders,
} from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { FeedRecorder } from '@stainlex/status/test-support/recorded-feeds';

import { CountingRandom } from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import { createDoctor } from '../doctor.module.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions, IDoctorSources } from '../interfaces/i-doctor-options.js';
import type { IDoctorReport } from '../interfaces/i-doctor-report.js';
import type { IDoctorStore } from '../interfaces/i-doctor-store.js';
import type { IDnsLookup } from '../ports/dns-lookup.port.js';
import type { IHostDiskState } from '../ports/host-disk.port.js';
import { HandClock } from './admin-access.spec-support.js';

/** `publicUrl` of the page. */
export const doctorPublicUrl = 'https://status.larkmoor.example';

/** `adminUrl` of the page. */
export const doctorAdminUrl = 'https://status-admin.larkmoor.example';

/** Where the server itself listens, behind its proxy. */
export const doctorServerUrl = 'http://127.0.0.1:8080';

/** What a site answers: a part of an exchange over the usual one, or that it never does. */
export type SiteAnswer = Partial<IMonitorHttpExchange> | 'hang';

/** Answers a request; `null` leaves it to the usual site. */
export type SiteRule = (url: URL, usual: IMonitorHttpExchange) => SiteAnswer | null;

/** @returns an answer with a text. */
export function answerWith(
  status: number,
  text = '',
  headers: Record<string, string> = {},
): IMonitorHttpExchange {
  return { status, headers, body: new TextEncoder().encode(text), timeMs: 1, failure: null };
}

/** The DNS of the test. A name it does not have has no records. */
export class FakeDns implements IDnsLookup {
  /** The name servers, by domain. */
  readonly nameServers = new Map<string, string[]>();

  /** The TXT records, by name. */
  readonly textRecords = new Map<string, string[]>();

  /** The addresses, by host. */
  readonly addresses = new Map<string, string[]>();

  /** The names that no server answers for. */
  readonly silentNames = new Set<string>();

  readTextRecords(name: string): Promise<string[]> {
    return this.read(this.textRecords, name);
  }

  readNameServers(name: string): Promise<string[]> {
    return this.read(this.nameServers, name);
  }

  readAddresses(name: string): Promise<string[]> {
    return this.read(this.addresses, name);
  }

  private read(records: ReadonlyMap<string, string[]>, name: string): Promise<string[]> {
    return this.silentNames.has(name)
      ? Promise.reject(new Error('ETIMEOUT'))
      : Promise.resolve(records.get(name) ?? []);
  }
}

/**
 * Makes what `GET P/doctor` looks at on a host without stores, where nothing answers at the admin's address.
 *
 * @param reader - reads the page's database.
 * @param httpRequester - answers the doctor's calls.
 * @returns the sources.
 */
export function createDoctorSources(
  reader: IStatusReader,
  httpRequester: IHttpRequester,
): IDoctorSources {
  return {
    config: { adminUrl: 'http://localhost:8480', trustedProxies: 0 },
    serverUrl: doctorServerUrl,
    ...{ offParts: [], configDiagnostics: [], httpRequester },
    stores: { page: null, backup: null, monitorHistory: [] },
    dnsLookup: new FakeDns(),
    hostDisk: { read: () => Promise.resolve({ freeBytes: 2 ** 40, networkKind: null }) },
    openReader: () => Promise.resolve(reader),
  };
}

/** @returns a store as the doctor gets it, whose key is as it should be. */
export function toStore(address: string, target: InMemoryPublishTarget): IDoctorStore {
  return {
    address,
    checkCredentials: () => null,
    open: () => target,
    toKeylessAddress: (key) => `https://larkmoor-monitor.s3.amazonaws.com/${key}`,
  };
}

/** A page that is set up well, with its stores, its admin and its DNS, for a spec to break one thing after the other. */
export class DoctorWorld implements IHttpRequester {
  readonly clock = new HandClock();

  /** The public store, with a page in it. */
  readonly pageTarget = new InMemoryPublishTarget(this.clock);

  readonly backupTarget = new InMemoryPublishTarget(this.clock);

  /** The store of the monitor, with a feed in it. */
  readonly monitorTarget = new InMemoryPublishTarget(this.clock);

  readonly dns = new FakeDns();

  /** Every address that was opened. */
  readonly openedUrls: string[] = [];

  disk: IHostDiskState = { freeBytes: 20 * 1024 ** 3, networkKind: null };

  config: IStatusConfig = {
    ...{ publicUrl: doctorPublicUrl, adminUrl: doctorAdminUrl, trustedProxies: 1 },
    ...{ publishTo: 's3://larkmoor-status', backupTo: 's3://larkmoor-private/status' },
    monitorHistory: ['s3://larkmoor-monitor'],
  };

  /** What is not as {@link config} and the stores say. */
  options: Partial<IDoctorOptions> = {};

  /** Makes the world, everything in it well. */
  static async open(): Promise<DoctorWorld> {
    const world = new DoctorWorld();
    await world.publish(7);
    await world.writeFeed();
    await world.recordDrill(world.clock.now().toISOString());
    world.dns.nameServers.set('larkmoor.example', ['ns1.page-dns.example.']);
    world.dns.nameServers.set('example.com', ['ns1.product-dns.example.']);
    world.dns.addresses.set('status.larkmoor.example', ['192.0.2.10']);
    world.dns.addresses.set('status-admin.larkmoor.example', ['198.51.100.20']);
    world.dns.addresses.set('api.example.com', ['203.0.113.30']);
    return world;
  }

  /** Changes what the sites answer. */
  rule: SiteRule = () => null;

  /** Writes the page to its store, as a publishing pass does. */
  async publish(serial: number): Promise<void> {
    const keys = ['index.html', 'history', 'assets/0a.css'];
    const live = { serial, checkedAt: this.clock.now().toISOString(), writer: 'admin' };
    const files = Object.fromEntries(keys.map((key) => [key, {}]));
    await Promise.all([
      this.write('index.html', `<!doctype html><html data-status-serial="${String(serial)}">`),
      this.write('history', '<!doctype html><title>History</title>'),
      this.write('assets/0a.css', 'body {}'),
      this.write('live.json', JSON.stringify(live)),
      this.write('publish.json', JSON.stringify({ files })),
    ]);
  }

  /** Leaves what `--drill` leaves in the page's store. */
  recordDrill(at: string): Promise<void> {
    return this.write(drillRecordKey, JSON.stringify({ at, generator: '0.5.0' }));
  }

  /** Writes the news of a run of the monitor that ends now. */
  async writeFeed(): Promise<void> {
    const feed = new FeedRecorder().run(this.clock.now().getTime(), { payments: 'p' });
    await this.monitorTarget.write(
      toStatusFeedKey(feed.location),
      new TextEncoder().encode(toStatusFeedText(feed)),
      { contentType: 'application/json', cacheControl: 'no-store' },
    );
  }

  /** @inheritdoc */
  send({ url }: IMonitorHttpRequest): Promise<IMonitorHttpExchange> {
    this.openedUrls.push(url);
    const address = new URL(url);
    const usual = this.answerUsually(address);
    const answer = this.rule(address, usual) ?? {};
    if (answer === 'hang') {
      return new Promise(() => undefined);
    }
    const isFailed = (answer.failure ?? null) !== null;
    return Promise.resolve({ ...(isFailed ? answerWith(0) : usual), ...answer });
  }

  /** Runs the doctor once. */
  async run(): Promise<IDoctorReport> {
    const { config, disk } = this;
    const reader: IStatusReader = { readAll: () => Promise.resolve([]) };
    const { backupTo, monitorHistory = [], publishTo } = config;
    return createDoctor(
      {
        ...{ config, offParts: [], configDiagnostics: [], httpRequester: this },
        ...{ dnsLookup: this.dns, isProxySeen: false, serverUrl: doctorServerUrl },
        hostDisk: { read: () => Promise.resolve(disk) },
        openReader: () => Promise.resolve(reader),
        stores: {
          page: publishTo === undefined ? null : toStore(publishTo, this.pageTarget),
          backup: backupTo === undefined ? null : toStore(backupTo, this.backupTarget),
          monitorHistory: monitorHistory.map((address) => toStore(address, this.monitorTarget)),
        },
        ...this.options,
      },
      { clock: this.clock, random: new CountingRandom() },
    ).run();
  }

  /** Runs the doctor once, and gives only what is wrong. */
  async findAll(): Promise<IDoctorFinding[]> {
    return (await this.run()).checks.flatMap(({ findings }) => findings);
  }

  private async write(key: string, text: string): Promise<void> {
    await this.pageTarget.write(key, new TextEncoder().encode(text), resolvePublishHeaders(key));
  }

  private answerUsually({ hostname, pathname }: URL): IMonitorHttpExchange {
    if ([doctorAdminUrl, doctorServerUrl].some((url) => new URL(url).hostname === hostname)) {
      return pathname === '/healthz' ? answerWith(200, 'healthy\n') : answerWith(200, 'sign in');
    }
    if (hostname !== new URL(doctorPublicUrl).hostname) {
      return answerWith(403, 'AccessDenied');
    }
    const file = this.pageTarget.files.get(pathname === '/' ? 'index.html' : pathname.slice(1));
    const date = { date: this.clock.now().toUTCString() };
    return file === undefined
      ? answerWith(404, 'not here', date)
      : {
          ...answerWith(200, '', {
            ...date,
            'content-type': file.contentType,
            'cache-control': file.cacheControl,
            'access-control-allow-origin': '*',
          }),
          body: file.bytes,
        };
  }
}
