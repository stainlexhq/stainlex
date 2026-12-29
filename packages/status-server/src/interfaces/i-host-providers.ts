/** Who serves a host name, as far as the DNS tells. */
export interface IHostProviders {
  /** The host name. */
  host: string;
  /** The providers of its name servers. */
  dnsProviders: ReadonlySet<string>;
  /** The networks its addresses are in. */
  networks: ReadonlySet<string>;
}
