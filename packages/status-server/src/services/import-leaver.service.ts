import {
  hashSubscriberAddress,
  ImportedRowKind,
  type IStatusStatement,
  type IStatusStore,
  type ISubscriber,
  SubscriberChannel,
  SubscriberState,
  SuppressionReason,
  toSubscriberDeletion,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { subscribersAtOnce } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IArrivalPage, IArrivalRun } from '../interfaces/i-arriving-subscriber.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { ImportStagingService } from './import-staging.service.js';
import { toSeenHash } from './seen-hash.function.js';
import { findStatuspageChannel, readStatuspageAddress } from './statuspage-person.function.js';

/** Every channel, so that the index by address is of use: without it each person who left reads all subscribers. */
const allChannelsSql = Object.values(SubscriberChannel)
  .map((channel) => `'${channel}'`)
  .join(', ');

/**
 * SQL for whether somebody is here only because others brought them: the import from Statuspage or any list, with a proof or without.
 * Whoever has a proof of their own is not, and whoever has yet to confirm only when an import noted a question for them.
 */
const isBroughtSql = `CASE subscriber.state WHEN '${SubscriberState.unconfirmed}' THEN EXISTS (SELECT 1 FROM importedRow
      WHERE kind IN ('${ImportedRowKind.waitingQuestion}', '${ImportedRowKind.askedQuestion}') AND externalId = subscriber.id)
    ELSE COALESCE(subscriber.consentJson ->> 'isOwn', 0) = 0 END`;

/** The subscriber on the page `?1`, by the channel `?2` and the hash `?3`, whom others brought. */
const broughtLeaverSql = `SELECT id FROM subscriber WHERE pageId = ?1 AND channel = ?2 AND addressHash = ?3 AND ${isBroughtSql}`;

/** Somebody who left there and has not come back, by what the database has of them here. */
interface ILeaver {
  channel: SubscriberChannel;
  addressHash: string;
}

/**
 * Keeps out whoever left at Statuspage (F50, design part 3 §13): of each only the keyed hash of the address is kept. Whoever was
 * brought here by any import is taken out, with the mail that waits for them, unless they confirmed here themselves.
 */
export class ImportLeaverService {
  /**
   * @param store - holds the subscribers.
   * @param staging - has the list of those who left.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly staging: Pick<ImportStagingService, 'list'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Finds those who left while the lists were read: they are in two of them under one id.
   *
   * @param importId - the import.
   * @param ids - the ids of some subscribers there.
   * @returns those of them who are in the list of the people who left.
   */
  async findGone(importId: string, ids: readonly string[]): Promise<ReadonlySet<string>> {
    const rows = await this.store.reader.readAll<Pick<IImportItem, 'externalId'>>({
      sql: `SELECT externalId FROM importItem
  WHERE importId = ?1 AND kind = ?2 AND externalId IN (SELECT value FROM json_each(?3))`,
      values: [importId, ImportItemKind.unsubscribed, JSON.stringify(ids)],
    });
    return new Set(rows.map(({ externalId }) => externalId));
  }

  /**
   * Goes through everybody who left there, once the people who come over are taken: keeps their hashes, and takes out those whom others
   * brought here, whichever import that was. Whoever came back there is among the coming under a new id, and has not left.
   *
   * @param importId - the import.
   * @param run - the pass that took the people.
   * @param beforeWrite - is called before each piece, and throws when the import may not go on; `null` to only count.
   * @returns how many are taken out, or would be.
   */
  async keepOut(
    importId: string,
    { page, seenHashes }: IArrivalRun,
    beforeWrite: (() => Promise<void>) | null,
  ): Promise<number> {
    if (page === null) return 0;
    const kind = ImportItemKind.unsubscribed;
    const takenOutIds = new Set<string>();
    let batch = await this.staging.list(importId, kind, '', subscribersAtOnce);
    while (batch.length > 0) {
      const found = await Promise.all(batch.map((item) => readLeaver(page, item)));
      const leavers = found
        .filter((leaver) => leaver !== null)
        .filter(({ addressHash, channel }) => !seenHashes.has(toSeenHash(channel, addressHash)));
      for (const { id } of await this.listBrought(page.id, leavers)) takenOutIds.add(id);
      if (beforeWrite !== null) {
        await beforeWrite();
        await this.write(page.id, leavers);
      }
      const lastId = batch.at(-1)?.externalId ?? '';
      batch = await this.staging.list(importId, kind, lastId, subscribersAtOnce);
    }
    return takenOutIds.size;
  }

  /** Writes what is due of some leavers, and nothing when all is as it should be. */
  private async write(pageId: string, leavers: readonly ILeaver[]): Promise<void> {
    const due = await this.listDue(pageId, leavers);
    const statements = due.flatMap((leaver) => this.toStatements(pageId, leaver));
    if (statements.length > 0) await this.store.outsideWrites.write(statements);
  }

  /** @returns those of some leavers of whom something is to be written: they are here by others, or their hash is missing. */
  private listDue(pageId: string, leavers: readonly ILeaver[]): Promise<ILeaver[]> {
    return this.store.reader.readAll<ILeaver>({
      sql: `SELECT leaver.value ->> 'channel' AS channel, leaver.value ->> 'addressHash' AS addressHash FROM json_each(?2) AS leaver
  WHERE NOT EXISTS (SELECT 1 FROM suppression WHERE addressHash = leaver.value ->> 'addressHash')
      AND NOT EXISTS (SELECT 1 FROM subscriber WHERE pageId = ?1 AND channel IN (${allChannelsSql})
        AND addressHash = leaver.value ->> 'addressHash' AND state <> '${SubscriberState.unconfirmed}')
    OR EXISTS (SELECT 1 FROM subscriber WHERE pageId = ?1 AND channel = leaver.value ->> 'channel'
      AND addressHash = leaver.value ->> 'addressHash' AND ${isBroughtSql})
  ORDER BY leaver.key`,
      values: [pageId, JSON.stringify(leavers)],
    });
  }

  /** @returns those of some leavers whom others brought here. */
  private listBrought(
    pageId: string,
    leavers: readonly ILeaver[],
  ): Promise<Array<Pick<ISubscriber, 'id'>>> {
    return this.store.reader.readAll<Pick<ISubscriber, 'id'>>({
      // `CROSS` keeps the order: the other way round SQLite reads every subscriber for each batch.
      sql: `SELECT subscriber.id FROM json_each(?2) AS leaver CROSS JOIN subscriber ON subscriber.pageId = ?1
    AND subscriber.channel = leaver.value ->> 'channel' AND subscriber.addressHash = leaver.value ->> 'addressHash'
  WHERE ${isBroughtSql}`,
      values: [pageId, JSON.stringify(leavers)],
    });
  }

  /** @returns the statements for one leaver. They look once more: somebody may have confirmed here a moment ago. */
  private toStatements(pageId: string, { addressHash, channel }: ILeaver): IStatusStatement[] {
    return [
      ...toSubscriberDeletion({ sql: broughtLeaverSql, values: [pageId, channel, addressHash] }),
      {
        // Mail goes to nobody whose hash is there, so whoever is subscribed here on their own must not get one.
        sql: `INSERT INTO suppression (addressHash, at, reason) SELECT ?1, ?2, '${SuppressionReason.left}'
  WHERE NOT EXISTS (SELECT 1 FROM subscriber WHERE pageId = ?3 AND channel IN (${allChannelsSql})
    AND addressHash = ?1 AND state <> '${SubscriberState.unconfirmed}')
  ON CONFLICT DO NOTHING`,
        values: [addressHash, this.clock.now().getTime(), pageId],
      },
    ];
  }
}

/** @returns somebody who left; `null` when Statuspage does not say where they were told. */
async function readLeaver(
  { suppressionKey }: IArrivalPage,
  { document }: IImportItem<ImportItemKind.unsubscribed>,
): Promise<ILeaver | null> {
  const channel = findStatuspageChannel(document);
  const address = channel === null ? null : readStatuspageAddress(document, channel);
  if (channel === null || address === null) return null;
  return { channel, addressHash: await hashSubscriberAddress(suppressionKey, address) };
}
