import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { thisMachineHosts } from '@stainlex/status';

import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { IHostProviders } from '../interfaces/i-host-providers.js';
import { toDnsProvider, toNetwork } from './dns-provider.function.js';
import type { DoctorFeedService } from './doctor-feed.service.js';

const { note, warning } = DiagnosticSeverity;

/** Whether a host is an IP address, which has no name servers. */
const ipAddressPattern = /^(?:[\d.]+|\[?[0-9a-f:]*:[0-9a-f:.]*\]?)$/i;

/** The most hosts one finding names. */
const namedHosts = 3;

/** Whether two sets have a member in common. */
function isShared(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  return [...left].some((one) => right.has(one));
}

/**
 * Compares who serves the page and the admin with who serves the hosts that the monitor calls (F50, X-5 and design part 1
 * §1): one provider for both takes the page down together with the product.
 *
 * @remarks
 * It asks the DNS and nobody else, so it goes by the name servers and the network of the addresses. One cloud with two
 * networks and other name servers is not found.
 */
export class DoctorProviderService implements IDoctorPart {
  /** The name servers of a domain, asked for once in a run, since most hosts are in few domains. */
  private readonly nameServers = new Map<string, Promise<string[]>>();

  /**
   * @param options - the addresses and the DNS.
   * @param feeds - knows the hosts that the monitor calls.
   */
  constructor(
    private readonly options: IDoctorOptions,
    private readonly feeds: Pick<DoctorFeedService, 'listHosts'>,
  ) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { name, nextStep } = doctorWords.providers;
    return this.options.stores.monitorHistory.length === 0 || this.listOwnHosts().length === 0
      ? []
      : [
          {
            name,
            failure: { code: 'Status/CheckNotMade', severity: note, nextStep },
            run: () => this.compare(),
          },
        ];
  }

  private async compare(): Promise<IDoctorFinding[]> {
    const ownHosts = this.listOwnHosts();
    // The monitor watches the page and the admin too.
    const productHosts = (await this.feeds.listHosts()).filter(
      (host) => !thisMachineHosts.has(host) && !ownHosts.some(([, own]) => own === host),
    );
    if (productHosts.length === 0) {
      return [{ code: 'Status/CheckNotMade', severity: note, ...doctorWords.noFeed }];
    }
    const [own, product] = await Promise.all([
      Promise.all(ownHosts.map(([, host]) => this.lookUp(host))),
      Promise.all(productHosts.map((host) => this.lookUp(host))),
    ]);
    const known = product.filter((one) => one !== null);
    const unknown = [...ownHosts.map(([, host]) => host), ...productHosts].filter(
      (_host, index) => [...own, ...product][index] === null,
    );
    return [
      ...ownHosts.flatMap(([what, host], index) =>
        this.describeShared([what, host], own[index] ?? null, known),
      ),
      ...(unknown.length === 0
        ? []
        : [
            {
              code: 'Status/CheckNotMade',
              severity: note,
              ...doctorWords.providers.unknown(nameSome(unknown)),
            },
          ]),
    ];
  }

  /** @returns the page and the admin, each with what it is called. */
  private listOwnHosts(): Array<readonly [string, string]> {
    const { config } = this.options;
    const { admin, page } = doctorWords.providers;
    return [[page, config.publicUrl] as const, [admin, config.adminUrl] as const].flatMap(
      ([what, url]) => {
        const host = url === undefined ? 'localhost' : new URL(url).hostname;
        return thisMachineHosts.has(host) ? [] : [[what, host] as const];
      },
    );
  }

  private describeShared(
    own: readonly [string, string],
    providers: IHostProviders | null,
    products: readonly IHostProviders[],
  ): IDoctorFinding[] {
    if (providers === null) {
      return [];
    }
    const { dnsProviders, networks } = providers;
    const byDns = products.filter((one) => isShared(one.dnsProviders, dnsProviders));
    const byNetwork = products.filter((one) => isShared(one.networks, networks));
    if (byDns.length === 0 && byNetwork.length === 0) {
      return [];
    }
    const toNames = (some: readonly IHostProviders[]): string[] =>
      nameSome(some.map(({ host }) => host));
    const advice = doctorWords.providers.shared(own, toNames(byDns), toNames(byNetwork));
    return [{ code: 'Status/SharedProvider', severity: warning, ...advice }];
  }

  /** @returns who serves a host; `null` when the DNS gives no answer. */
  private async lookUp(host: string): Promise<IHostProviders | null> {
    if (ipAddressPattern.test(host)) {
      const network = toNetwork(host.replace(/[[\]]/g, ''));
      return { host, dnsProviders: new Set(), networks: new Set([network]) };
    }
    try {
      const [servers, addresses] = await Promise.all([
        this.findNameServers(host),
        this.options.dnsLookup.readAddresses(host),
      ]);
      return {
        host,
        dnsProviders: new Set(servers.map(toDnsProvider)),
        networks: new Set(addresses.map(toNetwork)),
      };
    } catch {
      return null;
    }
  }

  /** Asks for the host's own name servers, and then for those of each domain above it, but for a last label alone. */
  private async findNameServers(host: string): Promise<string[]> {
    const labels = host.split('.');
    for (let start = 0; start <= labels.length - 2; start += 1) {
      const servers = await this.readNameServers(labels.slice(start).join('.'));
      if (servers.length > 0) {
        return servers;
      }
    }
    return [];
  }

  private readNameServers(domain: string): Promise<string[]> {
    const known = this.nameServers.get(domain) ?? this.options.dnsLookup.readNameServers(domain);
    this.nameServers.set(domain, known);
    return known;
  }
}

/** @returns the first few names, and how many more there are. */
function nameSome(names: readonly string[]): string[] {
  const more = names.length - namedHosts;
  return more > 0 ? [...names.slice(0, namedHosts), `${String(more)} more`] : [...names];
}
