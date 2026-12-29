import { Resolver } from 'node:dns/promises';

import type { IDnsLookup } from '@stainlex/status-server';

import { hasErrorCode } from './file-access.function.js';

/** How long one try waits for the DNS server, and how often it is asked: some seconds, and not Node's own half a minute. */
const resolverOptions = { timeout: 2_000, tries: 2 };

/** What a name without such a record, and one that does not exist, are answered with. */
const emptyAnswerCodes = ['ENODATA', 'ENOTFOUND'];

/** Asks the DNS server of the machine (F50, design part 1 §3), and not the files of the machine such as `hosts`. */
export class NodeDnsLookup implements IDnsLookup {
  private readonly resolver = new Resolver(resolverOptions);

  /** @param servers - other DNS servers than the machine's, as `address:port`. */
  constructor(servers?: readonly string[]) {
    if (servers !== undefined) {
      this.resolver.setServers(servers);
    }
  }

  /** @inheritdoc */
  async readTextRecords(name: string): Promise<string[]> {
    const records = await this.ask(this.resolver.resolveTxt(name));
    return records.map((parts) => parts.join(''));
  }

  /** @inheritdoc */
  readNameServers(name: string): Promise<string[]> {
    return this.ask(this.resolver.resolveNs(name));
  }

  /** @inheritdoc */
  async readAddresses(name: string): Promise<string[]> {
    const answers = await Promise.all([
      this.ask(this.resolver.resolve4(name)),
      this.ask(this.resolver.resolve6(name)),
    ]);
    return answers.flat();
  }

  /** @returns the records; none when the server says that there are none. */
  private async ask<T>(answer: Promise<T[]>): Promise<T[]> {
    try {
      return await answer;
    } catch (error) {
      if (hasErrorCode(error, emptyAnswerCodes)) {
        return [];
      }
      throw error;
    }
  }
}
