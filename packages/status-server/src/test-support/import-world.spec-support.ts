import {
  createStatusModule,
  type IPublishTarget,
  type ISiteComponent,
  type ISiteModel,
  type IStatusContentServices,
} from '@stainlex/status';

import { CountingRandom } from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import type { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportProblem } from '../interfaces/i-import-writing.js';
import type { IImportReading } from '../interfaces/i-import-reading.js';
import type { Pause } from '../interfaces/i-source-api-client-parts.js';
import type { IStatusImport } from '../interfaces/i-status-import.js';
import type { IStatuspageSubscriber } from '../interfaces/i-statuspage-subscriber.js';
import { ImportChoiceService } from '../services/import-choice.service.js';
import type { ImportPreviewService } from '../services/import-preview.service.js';
import { ImportReaderService } from '../services/import-reader.service.js';
import { ImportStagingService } from '../services/import-staging.service.js';
import type { ImportSubscriberService } from '../services/import-subscriber.service.js';
import { ImportUptimeReaderService } from '../services/import-uptime-reader.service.js';
import { PublishingPartService } from '../services/publishing-part.service.js';
import { StatuspageAccountService } from '../services/statuspage-account.service.js';
import { StatuspageSourceReader } from '../services/statuspage-source-reader.service.js';
import { WebCryptoSecretSource } from '../services/web-crypto.secret-source.js';
import { createStatusImport } from '../status-import.module.js';
import { AdminAccess } from './admin-access.spec-support.js';
import { FakeGuardedFetch } from './fake-guarded-fetch.spec-support.js';
import { noRestore, silentReports } from './idle-publishing.spec-support.js';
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
  const idStart = `${mode}${created_at}`.toLowerCase().replace(/[^a-z0-9]/g, '');
  return Array.from({ length: count }, (_value, place) => ({
    ...{ id: `${idStart}${String(place).padStart(5, '0')}`, mode, created_at },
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

  /** Answers for the images of the page. */
  readonly images = new FakeGuardedFetch();

  /** What a person can change on the page here. */
  readonly contents: IStatusContentServices;

  /** The import as the module builds it. */
  readonly importer: IStatusImport;

  private constructor(
    readonly access: AdminAccess,
    readonly statuspage: StatuspageStandIn,
  ) {
    const { clock, server } = access;
    this.staging = new ImportStagingService(server.store, clock, new CountingRandom());
    this.choices = new ImportChoiceService(this.staging);
    this.contents = createStatusModule(access.parts).createContentServices(server.store);
    this.importer = createStatusImport(server.store, {
      ...{ clock, contents: this.contents, httpRequester: statuspage, guardedFetch: this.images },
      ...{ publishTarget: access.publishTarget, secretSource: new WebCryptoSecretSource() },
      random: new CountingRandom(5),
      reportFailure: (line): never => {
        throw new Error(line);
      },
    });
    this.subscribers = this.importer.subscribers;
    this.previews = this.importer.previews;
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
    const clientParts = { clock, httpRequester: this.statuspage, pause: this.pause };
    const accounts = new StatuspageAccountService(clientParts);
    const sources = [new StatuspageSourceReader(accounts, this.staging, uptimes)];
    return new ImportReaderService(server.store.leases, this.staging, sources, clientParts);
  }

  /** Reads the account of the stand-in. */
  read(
    signal: AbortSignal = new AbortController().signal,
    apiKey = standInKey,
  ): Promise<IImportReading> {
    const pageId = this.statuspage.account.page.id;
    return this.createReader().read({
      ...{ source: ImportSource.statuspage, pageId, apiKey, signal },
    });
  }

  /** Reads the account, and brings the page, its components and their uptime over. @returns the import's id. */
  async bringOver(): Promise<string> {
    const { importId } = await this.read();
    const { pageId } = await this.importer.pages.write(importId);
    await this.importer.components.write({ importId, pageId });
    await this.importer.uptimes.write({ importId, pageId });
    return importId;
  }

  /** Imports the whole account as it is now, from the first question to the last row. @returns what must be done by hand. */
  async importAll(): Promise<readonly IImportProblem[]> {
    const { importId } = await this.read();
    const { pageId, problems } = await this.importer.pages.write(importId);
    const target = { importId, pageId };
    const all = [
      ...problems,
      ...(await this.importer.components.write(target)),
      ...(await this.importer.uptimes.write(target)),
      ...(await this.bringEventsOver(importId)),
    ];
    await this.subscribers.write(importId);
    await this.staging.discard(importId);
    return all;
  }

  /** Brings what was read of downtime, incidents and templates over. @returns what must be done by hand. */
  async bringEventsOver(importId: string): Promise<readonly IImportProblem[]> {
    const target = { importId, pageId: this.statuspage.account.page.id };
    return [
      ...(await this.importer.downtimes.write(target)),
      ...(await this.importer.incidents.write(target)),
      ...(await this.importer.templates.write(target)),
    ];
  }

  /** @returns what readers get now. */
  readPublicModel(): Promise<ISiteModel> {
    const previews = createStatusModule(this.access.parts).createPagePreview(
      this.access.server.store,
    );
    const addresses = { publicUrl: 'https://status.example.com', signUp: undefined };
    return previews.readModel(this.statuspage.account.page.id, addresses);
  }

  /** Publishes the page as it is now. @returns each file as a text, by its key. */
  async publish(): Promise<ReadonlyMap<string, string>> {
    const { access } = this;
    const pass = createStatusModule(access.parts).createPublishPass({
      ...{ store: access.server.store, target: access.publishTarget, isEmergencyFile: null },
      settings: {
        ...{ pageId: this.statuspage.account.page.id, publicUrl: 'https://status.example.com' },
        generator: '0.0.0-test',
      },
    });
    await pass.publish();
    const decoder = new TextDecoder();
    return new Map(
      [...access.publishTarget.files].map(([key, { bytes }]) => [key, decoder.decode(bytes)]),
    );
  }

  /**
   * Builds the part of a server that publishes the page to the store of this world.
   *
   * @param target - the way to that store; a spec may do something on it.
   */
  createPublishing(target: IPublishTarget = this.access.publishTarget): PublishingPartService {
    const { parts, server } = this.access;
    const { store } = server;
    return new PublishingPartService(
      store,
      {
        createPass: (pageId, _noteAnswer, isHeld) =>
          createStatusModule(parts).createPublishPass({
            ...{ store, target, isHeld, isEmergencyFile: null },
            settings: { pageId, publicUrl: 'https://status.example.com', generator: '0.0.0-test' },
          }),
        catchUp: noRestore,
      },
      parts,
      silentReports,
    );
  }

  /** @returns the front page that is public now; empty before the first one. */
  readFrontPage(): string {
    return new TextDecoder().decode(this.access.publishTarget.files.get('index.html')?.bytes);
  }

  /** @returns a component as readers get it now. */
  async findPublicComponent(componentId: string): Promise<ISiteComponent> {
    const { components } = await this.readPublicModel();
    const component = components.find(({ id }) => id === componentId);
    if (component === undefined) throw new Error(`There is no component ${componentId}.`);
    return component;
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
