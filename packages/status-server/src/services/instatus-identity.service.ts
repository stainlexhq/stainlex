import {
  hashSubscriberAddress,
  hashWithPageKey,
  ImportedRowKind,
  type IStatusReader,
  SubscriberState,
} from '@stainlex/status';

import { instatusApi } from '../constants/instatus-api.constant.js';
import type { IArrivalPage } from '../interfaces/i-arriving-subscriber.js';
import type { IPersonIdentity } from '../interfaces/i-person-identity.js';
import type { StagedSubscriber } from '../interfaces/i-staged-documents.js';
import { findStatuspageChannel, readStatuspageAddress } from './statuspage-person.function.js';

/** How many characters of the hash an id has: as many as no two people share, and fewer than an id may have. */
const idLength = 24;

/** Somebody of the list with an address. */
interface IAddressed {
  externalId: string;
  id: string;
  channel: string;
  addressHash: string;
}

/** The ids of rows that were found. */
interface IFoundRow {
  id: string;
}

/**
 * Says who somebody of Instatus is here (F50, the import from Instatus §5.2).
 *
 * @remarks
 * Instatus keeps the id of somebody whose address is changed. Here **another address is another person:** nobody has shown that it is
 * theirs, so the old one leaves, and the new one is asked about like anybody new. So the id here is made of both, with the page's own
 * key, and nobody can read either from it.
 */
export class InstatusIdentityService {
  /** @param reader - knows whom an import brought before. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Finds the identities of some people.
   *
   * @param page - the page here.
   * @param people - a hundred or so, as they are staged.
   * @returns who each is, by the id in the staging table; nobody whose address cannot be used.
   */
  async resolve(
    page: IArrivalPage,
    people: readonly StagedSubscriber[],
  ): Promise<ReadonlyMap<string, IPersonIdentity>> {
    const all = await Promise.all(people.map((person) => toAddressed(page, person)));
    const addressed = all.filter((one) => one !== null);
    const [noted, here] = await Promise.all([
      this.findNoted(addressed),
      this.findHere(page, addressed),
    ]);
    return new Map(
      addressed.map(({ addressHash, channel, externalId, id }) => [
        externalId,
        { id, isKeptBefore: noted.has(id) || here.has(`${channel} ${addressHash}`) },
      ]),
    );
  }

  /** @returns those whom an import brought as active, whether they are here still or not. */
  private async findNoted(people: readonly IAddressed[]): Promise<ReadonlySet<string>> {
    const rows = await this.reader.readAll<IFoundRow>({
      sql: `SELECT externalId AS id FROM importedRow
  WHERE kind = '${ImportedRowKind.subscriber}' AND externalId IN (SELECT value FROM json_each(?1))`,
      values: [JSON.stringify(people.map(({ id }) => id))],
    });
    return new Set(rows.map(({ id }) => id));
  }

  /** @returns the channels and hashes of those who are here by an import from Instatus, under whichever id they had there then. */
  private async findHere(
    { id: pageId }: IArrivalPage,
    people: readonly IAddressed[],
  ): Promise<ReadonlySet<string>> {
    const rows = await this.reader.readAll<IFoundRow>({
      // `CROSS` keeps the order: the other way round SQLite reads every subscriber for each batch.
      sql: `SELECT subscriber.channel || ' ' || subscriber.addressHash AS id FROM json_each(?2) AS wanted CROSS JOIN subscriber
    ON subscriber.pageId = ?1 AND subscriber.channel = wanted.value ->> 'channel' AND subscriber.addressHash = wanted.value ->> 'addressHash'
  WHERE state <> '${SubscriberState.unconfirmed}' AND consentJson ->> 'importSource' = '${instatusApi.source}'`,
      values: [pageId, JSON.stringify(people)],
    });
    return new Set(rows.map(({ id }) => id));
  }
}

/** @returns somebody with what tells them apart; `null` without an address that can be used. */
async function toAddressed(
  { suppressionKey }: IArrivalPage,
  person: StagedSubscriber,
): Promise<IAddressed | null> {
  const channel = findStatuspageChannel(person);
  const address = channel === null ? null : readStatuspageAddress(person, channel);
  if (channel === null || address === null) return null;
  const [addressHash, name] = await Promise.all([
    hashSubscriberAddress(suppressionKey, address),
    hashWithPageKey(suppressionKey, `Instatus subscriber ${person.id} ${address}`),
  ]);
  return { externalId: person.id, id: name.slice(0, idLength), channel, addressHash };
}
