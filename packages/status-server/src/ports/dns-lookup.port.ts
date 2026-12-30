/**
 * Reads the DNS records of a name, for `status doctor` (F50, design part 1 §3).
 *
 * @remarks
 * A name that does not exist, or has no record of the kind, gives an empty list; a lookup that fails rejects.
 */
export interface IDnsLookup {
  /**
   * Reads the TXT records, which hold a mail domain's SPF and DMARC rules.
   *
   * @param name - the domain name.
   * @returns each record as one text, its parts joined.
   */
  readTextRecords(name: string): Promise<string[]>;

  /**
   * Reads the name servers, which tell whether two hosts share a DNS provider.
   *
   * @param name - the domain name.
   * @returns the host names of the servers.
   */
  readNameServers(name: string): Promise<string[]>;

  /**
   * Reads the addresses, version 4 and version 6.
   *
   * @param name - the domain name.
   * @returns the IP addresses.
   */
  readAddresses(name: string): Promise<string[]>;
}
