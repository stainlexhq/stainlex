import {
  hashSubscriberAddress,
  type IStatusStatement,
  type IStatusStore,
  SubscriberChannel,
  SubscriberState,
  SuppressionReason,
  toSubscriberDeletion,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { statuspageSourceStart } from '../constants/import-consent-words.constant.js';
import { subscribersAtOnce } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IArrivalPage } from '../interfaces/i-arriving-subscriber.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { ImportStagingService } from './import-staging.service.js';
import { findStatuspageChannel, readStatuspageAddress } from './statuspage-person.function.js';

/** Every channel, so that the index by address is of use: without it each person who left reads all subscribers. */
const allChannelsSql = Object.values(SubscriberChannel)
  .map((channel) => `'${channel}'`)
  .join(', ');

/**
 * The subscriber on the page `?1`, by the channel `?2` and the hash `?3`, who left at Statuspage as `?4` and is here only by the
 * import `?5` or an earlier one. Whoever signed up here themselves stays, and so does whoever came back there: they are in the list
 * of the active ones under a new id.
 */
const broughtLeaverSql = `SELECT id FROM subscriber WHERE pageId = ?1 AND channel = ?2 AND addressHash = ?3
    AND (id = ?4 OR (substr(consentJson ->> 'source', 1, ${String(statuspageSourceStart.length)}) = '${statuspageSourceStart}'
      AND NOT EXISTS (SELECT 1 FROM importItem WHERE importId = ?5 AND externalId = subscriber.id
        AND kind IN ('${ImportItemKind.activeSubscriber}', '${ImportItemKind.quarantinedSubscriber}'))))`;

/**
 * Keeps out whoever left at Statuspage (F50, design part 3 §13): of each only the keyed hash of the address is kept. Whoever came
 * here by an earlier import and left there since, through the link in an old email, is taken out.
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
   * Keeps the hashes of everybody who left there, once the people who come over are written.
   *
   * @param importId - the import.
   * @param page - the page.
   */
  async keepOut(importId: string, page: IArrivalPage): Promise<void> {
    const kind = ImportItemKind.unsubscribed;
    let batch = await this.staging.list(importId, kind, '', subscribersAtOnce);
    while (batch.length > 0) {
      const statements = await Promise.all(
        batch.map((leaver) => this.toStatements(importId, page, leaver)),
      );
      await this.store.outsideWrites.write(statements.flat());
      batch = await this.staging.list(
        importId,
        kind,
        batch.at(-1)?.externalId ?? '',
        subscribersAtOnce,
      );
    }
  }

  /** @returns the statements for one person; none when Statuspage does not say where they were told. */
  private async toStatements(
    importId: string,
    { id: pageId, suppressionKey }: IArrivalPage,
    { document, externalId }: IImportItem<ImportItemKind.unsubscribed>,
  ): Promise<IStatusStatement[]> {
    const channel = findStatuspageChannel(document);
    const address = channel === null ? null : readStatuspageAddress(document, channel);
    if (address === null || channel === null) return [];
    const addressHash = await hashSubscriberAddress(suppressionKey, address);
    return [
      ...toSubscriberDeletion({
        sql: broughtLeaverSql,
        values: [pageId, channel, addressHash, externalId, importId],
      }),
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
