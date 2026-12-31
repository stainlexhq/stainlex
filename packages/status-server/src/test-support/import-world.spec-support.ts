import { CountingRandom } from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import type { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportReading } from '../interfaces/i-import-reading.js';
import type { Pause } from '../interfaces/i-statuspage-client-parts.js';
import type { IStatuspageSubscriber } from '../interfaces/i-statuspage-subscriber.js';
import { ImportChoiceService } from '../services/import-choice.service.js';
import { ImportConsentService } from '../services/import-consent.service.js';
import { ImportFactsService } from '../services/import-facts.service.js';
import { ImportLeaseService } from '../services/import-lease.service.js';
import { ImportLeaverService } from '../services/import-leaver.service.js';
import { ImportPreviewService } from '../services/import-preview.service.js';
import { ImportReaderService } from '../services/import-reader.service.js';
import { ImportStagingService } from '../services/import-staging.service.js';
import { ImportSubscriberService } from '../services/import-subscriber.service.js';
import { ImportUptimeReaderService } from '../services/import-uptime-reader.service.js';
import { SubscriberArrivalService } from '../services/subscriber-arrival.service.js';
import { WebCryptoSecretSource } from '../services/web-crypto.secret-source.js';
import { AdminAccess } from './admin-access.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
  standInKey,
  StatuspageStandIn,
} from './statuspage-stand-in.spec-support.js';

/** The day after the trial page was recorded, so that its days are over. */
const startMs = Date.parse('2026-12-31T09:00:00Z');

/** @returns people of one channel, each with an address of their own. */
export function createPeople(
  count: number,
  fields: Partial<IStatuspageSubscriber> = {},
): IStatuspageSubscriber[] {
  const { created_at = '2025-05-01T10:00:00Z', mode = 'email' } = fields;
  return Array.from({ length: count }, (_value, place) => ({
    ...{ id: `${mode}${created_at}${String(place)}`, mode, created_at },
    ...{
      skip_confirmation_notification: false,
      email: `sentinel${created_at.replace(/\D/g, '')}n${String(place)}@example.com`,
    },
    ...{ quarantined_at: null, purge_at: null },
    ...fields,
  }));
}

/** Importers over one database file and one stand-in for Statuspage. Waiting moves the clock and takes no time. */
export class ImportWorld {
  /** When each request came, by the clock. */
  readonly requestTimes: number[] = [];

  /** The staging table. */
  readonly staging: ImportStagingService;

  /** Says what the import will do. */
  readonly previews: ImportPreviewService;

  /** Keeps the answer to its question. */
  readonly choices: ImportChoiceService;

  /** Brings the subscribers over. */
  readonly subscribers: ImportSubscriberService;

  private constructor(
    readonly access: AdminAccess,
    readonly statuspage: StatuspageStandIn,
  ) {
    const { clock, server } = access;
    this.staging = new ImportStagingService(server.store, clock, new CountingRandom());
    this.choices = new ImportChoiceService(this.staging);
    this.subscribers = new ImportSubscriberService(
      {
        ...{ store: server.store, staging: this.staging, choices: this.choices, clock },
        ...{ random: new CountingRandom(7), consents: new ImportConsentService() },
        arrivals: new SubscriberArrivalService(server.store, clock, new WebCryptoSecretSource()),
        importLease: new ImportLeaseService(server.store.leases),
      },
      new ImportLeaverService(server.store, this.staging, clock),
    );
    const facts = new ImportFactsService(server.store.reader, this.staging, this.subscribers);
    this.previews = new ImportPreviewService(facts);
    statuspage.onRequest = (path): void => {
      this.requestTimes.push(clock.now().getTime());
      this.onRequest(path);
    };
  }

  /** @param account - what Statuspage holds; the recorded page unless said otherwise. */
  static async open(account: IStandInAccount = readRecordedAccount()): Promise<ImportWorld> {
    const access = await AdminAccess.open([]);
    access.clock.advance(startMs - access.clock.now().getTime());
    return new ImportWorld(access, await StatuspageStandIn.start(account));
  }

  /** What the stand-in does when a request comes, beside noting the time. */
  onRequest: (path: string) => void = (): void => undefined;

  /** Waits by moving the clock. */
  readonly pause: Pause = (durationMs) => {
    this.access.clock.advance(durationMs);
    return Promise.resolve();
  };

  async close(): Promise<void> {
    await this.statuspage.close();
    await this.access.close();
  }

  /** A reader as a server that has just started has it. */
  createReader(): ImportReaderService {
    const { clock, server } = this.access;
    const uptimes = new ImportUptimeReaderService(this.staging, clock);
    return new ImportReaderService(server.store.leases, this.staging, uptimes, {
      ...{ clock, httpRequester: this.statuspage, pause: this.pause },
    });
  }

  /** Reads the account of the stand-in. */
  read(
    signal: AbortSignal = new AbortController().signal,
    apiKey = standInKey,
  ): Promise<IImportReading> {
    const pageId = this.statuspage.account.page.id;
    return this.createReader().read({ pageId, apiKey, signal });
  }

  /** @returns every row of a kind that an import has read. */
  async listAll<TKind extends ImportItemKind>(
    importId: string,
    kind: TKind,
  ): Promise<Array<IImportItem<TKind>>> {
    const all: Array<IImportItem<TKind>> = [];
    for (;;) {
      const batch = await this.staging.list(importId, kind, all.at(-1)?.externalId ?? '', 500);
      if (batch.length === 0) return all;
      all.push(...batch);
    }
  }

  /** @returns the staging table without its times and the import's id, by its key. */
  readRows(): Promise<object[]> {
    return this.access.server.store.reader.readAll<object>({
      sql: 'SELECT kind, externalId, documentJson, state FROM importItem ORDER BY importId, kind, externalId',
      values: [],
    });
  }
}
