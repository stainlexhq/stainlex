import { createStatusModule, type ISiteModel, type IStatusContentServices } from '@stainlex/status';

import { CountingRandom } from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import type { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { IImportFacts } from '../interfaces/i-import-facts.js';
import type { IImportItem, IImportItemRow } from '../interfaces/i-import-item.js';
import type { IImportReading } from '../interfaces/i-import-reading.js';
import type { IImportResult } from '../interfaces/i-import-run.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { IStatusImport } from '../interfaces/i-status-import.js';
import { ImportFactsService } from '../services/import-facts.service.js';
import { ImportReaderService } from '../services/import-reader.service.js';
import { ImportReadingService } from '../services/import-reading.service.js';
import { WebCryptoSecretSource } from '../services/web-crypto.secret-source.js';
import { createImportSources, createStatusImport } from '../status-import.module.js';
import { AdminAccess } from './admin-access.spec-support.js';
import { FakeGuardedFetch, type HostRule } from './fake-guarded-fetch.spec-support.js';
import {
  type IInstatusAccount,
  InstatusStandIn,
  instatusStandInKey,
  readInstatusAccount,
} from './instatus-stand-in.spec-support.js';

/** A minute after the trial page was recorded, so that what was open then still is. */
const startMs = Date.parse('2026-12-03T13:05:00Z');

/** @returns whether a maintenance was over before it could begin. */
function isCalledOff({ resolved = null, start = null }: IJsonObject = {}): boolean {
  return typeof resolved === 'string' && typeof start === 'string' && resolved < start;
}

/** An importer over one database file and one stand-in for Instatus. Waiting moves the clock and takes no time. */
export class InstatusWorld {
  /** When each request came, by the clock. */
  readonly requestTimes: number[] = [];

  /** Answers for the images of the page, and for the public pages of its incidents, which show everything that was written. */
  readonly images = new FakeGuardedFetch();

  /** What a person can change on the page here. */
  readonly contents: IStatusContentServices;

  /** The import as the module builds it. */
  readonly importer: IStatusImport;

  /** What the public list of components answers instead; `null` for the account. */
  answerPublicList: HostRule | null = null;

  private constructor(
    readonly access: AdminAccess,
    readonly instatus: InstatusStandIn,
  ) {
    const { clock, server } = access;
    this.contents = createStatusModule(access.parts).createContentServices(server.store);
    this.importer = createStatusImport(server.store, {
      ...{ clock, contents: this.contents, httpRequester: instatus, guardedFetch: this.images },
      ...{ publishTarget: access.publishTarget, secretSource: new WebCryptoSecretSource() },
      random: new CountingRandom(5),
      reportFailure: (line): never => {
        throw new Error(line);
      },
    });
    this.images.rules.set('larkmoor.instatus.com', (path) => {
      if (path === '/components.json') return (this.answerPublicList ?? this.listComponents)(path);
      if (path === '/v3/summary.json') return this.answerSummary(path);
      const { maintenances } = instatus.account;
      const isMaintenance = maintenances.some(({ id }) => path === `/${id as string}`);
      return (isMaintenance ? this.answerMaintenancePage : this.answerIncidentPage)(path);
    });
    instatus.onRequest = (path): void => {
      this.requestTimes.push(clock.now().getTime());
      this.onRequest(path);
    };
  }

  /** @param account - what Instatus holds; the recorded page unless said otherwise. */
  static async open(account: IInstatusAccount = readInstatusAccount()): Promise<InstatusWorld> {
    const access = await AdminAccess.open([]);
    const { clock } = access;
    clock.advance(startMs - clock.now().getTime());
    const instatus = await InstatusStandIn.start(account, () => clock.now().getTime());
    return new InstatusWorld(access, instatus);
  }

  /** What the public page of an incident answers: everything that was written, unless a spec says otherwise. */
  answerIncidentPage: HostRule = (path) => {
    const incident = this.instatus.account.incidents.find(({ id }) => path === `/${id as string}`);
    const updates = (incident?.updates ?? []) as readonly IJsonObject[];
    return {
      text: updates.map(({ messageHtml }) => `<div>${messageHtml as string}</div>`).join(''),
    };
  };

  /** What the summary answers: the maintenances that go on or are to come. */
  answerSummary: HostRule = () => {
    const active = this.instatus.account.maintenances
      .filter(({ status }) => status !== 'COMPLETED')
      .filter(({ id }) => !this.instatus.account.unlistedIds.includes(id as string))
      .map(({ id, name }) => ({ id, name }));
    return { text: JSON.stringify({ page: {}, activeMaintenances: active }) };
  };

  /**
   * What the public page of a maintenance answers, as it was seen (raw 21 §1 and §5): 200 for a public one, the way to the front page
   * for a private one, and 500 for one that was called off.
   */
  answerMaintenancePage: HostRule = (path) => {
    const { maintenances, unlistedIds } = this.instatus.account;
    const found = maintenances.find(({ id }) => path === `/${id as string}`);
    if (unlistedIds.includes(path.slice(1))) {
      return { text: '<h1>Larkmoor</h1>', address: 'https://larkmoor.instatus.com/' };
    }
    return isCalledOff(found) ? { status: 500 } : { text: `<h1>${found?.name as string}</h1>` };
  };

  /** What the stand-in does when a request comes, beside noting the time. */
  onRequest: (path: string) => void = (): void => undefined;

  /** Is called with the length of every wait. */
  onPause: (durationMs: number) => void = (): void => undefined;

  async close(): Promise<void> {
    await this.instatus.close();
    await this.access.close();
  }

  /**
   * Reads the account from the list of its pages on, as the screen and the command do, with a reader that has just started.
   *
   * @param signal - stops it.
   */
  async read(signal: AbortSignal = new AbortController().signal): Promise<IImportReading> {
    const { clock, server } = this.access;
    const { leases, reader } = server.store;
    const { staging } = this.importer;
    const pause = (durationMs: number): Promise<void> => {
      clock.advance(durationMs);
      this.onPause(durationMs);
      return Promise.resolve();
    };
    const clientParts = { clock, httpRequester: this.instatus, pause };
    const sources = createImportSources(server.store, staging, {
      ...{ ...clientParts, guardedFetch: this.images },
    });
    const pageReader = new ImportReaderService(leases, staging, sources, clientParts);
    const reading = await new ImportReadingService(sources, pageReader, staging, reader).read({
      ...{ source: ImportSource.instatus, apiKey: instatusStandInKey, signal, pageId: null },
      finishedKeptMs: 604_800_000,
      choosePage: () => Promise.resolve(null),
    });
    return reading ?? { importId: '', isComplete: false };
  }

  /** Lists the components as the public page does: those of a group beside it. */
  private readonly listComponents: HostRule = () => {
    const { components, unlistedIds } = this.instatus.account;
    const all = components.flatMap((one) => [
      one,
      ...((one.children ?? []) as readonly IJsonObject[]),
    ]);
    const shown = all.filter(({ id }) => typeof id === 'string' && !unlistedIds.includes(id));
    return {
      text: JSON.stringify({
        components: shown.map(({ id, name, status }) => ({ id, name, status })),
      }),
    };
  };

  /**
   * Reads the account as it is now, and writes it.
   *
   * @param choice - the answer to the question about its people; `null` without one.
   * @returns what the import did.
   */
  async importAll(choice: OldSubscriberChoice | null = null): Promise<IImportResult> {
    const { importId } = await this.read();
    const { signal } = new AbortController();
    const result = await this.importer.writer.write(importId, choice, signal);
    if (result === null) throw new Error('The import was stopped.');
    return result;
  }

  /** @returns what the report says things about. */
  async readFacts(importId: string): Promise<IImportFacts> {
    const { reader } = this.access.server.store;
    const { staging, subscribers } = this.importer;
    const facts = await new ImportFactsService(reader, staging, subscribers).readFacts(importId);
    if (facts === null) throw new Error('Not everything is read.');
    return facts;
  }

  /** @returns what every row of a kind holds. */
  async listDocuments<TKind extends ImportItemKind>(
    importId: string,
    kind: TKind,
  ): Promise<Array<IImportItem<TKind>['document']>> {
    const rows = await this.importer.staging.list(importId, kind, '', 20_000);
    return rows.map(({ document }) => document);
  }

  /** @returns the staging table, by its key, without the import's id and the times at which something was read. */
  async readRows(): Promise<Array<Omit<IImportItemRow, 'state'> & { kind: ImportItemKind }>> {
    const rows = await this.access.server.store.reader.readAll<
      Omit<IImportItemRow, 'state'> & { kind: ImportItemKind }
    >({
      sql: 'SELECT kind, externalId, documentJson FROM importItem ORDER BY importId, kind, externalId',
      values: [],
    });
    return rows.map(({ documentJson, ...row }) => ({
      ...row,
      documentJson: documentJson.replaceAll(/"(readAtMs|untilMs)":\d+/g, '"$1":0'),
    }));
  }

  /** Publishes the page as it is now. @returns each file as a text, by its key. */
  async publish(): Promise<ReadonlyMap<string, string>> {
    const { parts, publishTarget, server } = this.access;
    const pass = createStatusModule(parts).createPublishPass({
      ...{ store: server.store, target: publishTarget, isEmergencyFile: null },
      settings: {
        pageId: this.instatus.account.pages[0]?.id as string,
        ...{ publicUrl: 'https://status.example.com', generator: '0.0.0-test' },
      },
    });
    await pass.publish();
    const decoder = new TextDecoder();
    return new Map(
      [...publishTarget.files].map(([key, { bytes }]) => [key, decoder.decode(bytes)]),
    );
  }

  /** @returns what readers get now. */
  readPublicModel(): Promise<ISiteModel> {
    const { parts, server } = this.access;
    const addresses = { publicUrl: 'https://status.example.com', signUp: undefined };
    return createStatusModule(parts)
      .createPagePreview(server.store)
      .readModel(this.instatus.account.pages[0]?.id as string, addresses);
  }
}
