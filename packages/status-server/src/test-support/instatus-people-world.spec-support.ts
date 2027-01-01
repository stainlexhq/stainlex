import type { IHttpRequester, IMonitorHttpExchange, IMonitorHttpRequest } from '@stainlex/monitor';
import { createStatusModule, hashSubscriberAddress } from '@stainlex/status';

import { CountingRandom } from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import { statuspageApi } from '../constants/statuspage-api.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { ImportSubject } from '../enums/import-subject.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { IImportReading } from '../interfaces/i-import-reading.js';
import type { IImportReport, IImportReportLine } from '../interfaces/i-import-report.js';
import type { IImportedSubscribers } from '../interfaces/i-imported-subscribers.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { ISourceApi } from '../interfaces/i-source-api.js';
import type { IStagedPage } from '../interfaces/i-staged-documents.js';
import type { IStatusImport } from '../interfaces/i-status-import.js';
import type {
  IStatuspageComponent,
  IStatuspageComponentGroup,
} from '../interfaces/i-statuspage-component.js';
import type { IImportSourceReader } from '../ports/import-source-reader.port.js';
import { ImportMissingService } from '../services/import-missing.service.js';
import { ImportReaderService } from '../services/import-reader.service.js';
import { ImportStagingService } from '../services/import-staging.service.js';
import { InstatusPeopleReader } from '../services/instatus-people-reader.service.js';
import { WebCryptoSecretSource } from '../services/web-crypto.secret-source.js';
import { createStatusImport } from '../status-import.module.js';
import type { AdminAccess } from './admin-access.spec-support.js';
import { FakeGuardedFetch } from './fake-guarded-fetch.spec-support.js';
import { readRecorded } from './statuspage-stand-in.spec-support.js';
import { type ISubscriberTestRow, SubscriberWorld } from './subscriber-world.spec-support.js';

/** The page there that is imported unless a spec says otherwise. */
export const instatusPageId = 'cm0larkmoorpage0000000000';

/** A key that must be in no message, row or address. */
const instatusKey = 'inst_sk_sentinelKey0123456789';

/** The API as far as the people need it. The reader of the account has the real one (task 1908). */
const instatusTestApi: ISourceApi = {
  ...statuspageApi,
  ...{ source: ImportSource.instatus, baseUrl: 'https://api.instatus.com' },
  toAuthorization: (apiKey) => `Bearer ${apiKey}`,
};

/** What the import reads of a row of the list. A real one has more (raw 23 §3). */
export interface IInstatusPersonRow {
  id: string;
  email: string | null;
  phone: string | null;
  webhook: string | null;
  webhookEmail: string | null;
  confirmed: boolean;
  approved: boolean;
  all: boolean;
  components: ReadonlyArray<string | IJsonObject>;
  /** Since when they are in the list. The reference leaves it out. */
  createdAt?: string | null;
}

/** One answer in place of the list. */
export interface IPeopleAnswer {
  status: number;
  body: object;
}

/** What a key whose role may not read subscribers gets, as recorded (raw 20 §1). */
export const roleRefusal: IPeopleAnswer = {
  status: 403,
  body: {
    error: { code: 'role_not_allowed', message: 'This API key’s role can’t view subscribers.' },
  },
};

/** @returns somebody at Instatus who has the whole page by email. */
export function instatusPerson(
  name: string,
  fields: Partial<IInstatusPersonRow> = {},
): IInstatusPersonRow {
  return {
    ...{ id: name, email: `${name}@example.com`, phone: null, webhook: null, webhookEmail: null },
    ...{ confirmed: true, approved: true, all: true, components: [] },
    ...fields,
  };
}

/** @returns many people, whose ids are in the order of the list. */
export function listPeople(count: number): IInstatusPersonRow[] {
  return Array.from({ length: count }, (_value, place) =>
    instatusPerson(`p${String(place).padStart(6, '0')}`),
  );
}

/** @returns what a report says about something this account has. */
export function findLine(
  { lines }: IImportReport,
  wanted: ImportSubject,
): IImportReportLine | undefined {
  return lines.find(({ count, subject }) => subject === wanted && count !== 0);
}

/** The import of the people of Instatus over one database, with answers in place of its API. */
export class InstatusPeopleWorld implements IHttpRequester {
  /** Who is in the list. A spec may change it before and while it is read. */
  people: IInstatusPersonRow[] = [];

  /** Which page of Instatus is imported. */
  pageId = instatusPageId;

  /** Every address that was asked for, in order. */
  readonly paths: string[] = [];

  readonly importer: IStatusImport;

  readonly staging: ImportStagingService;

  /** The components that come over. */
  private readonly components: ReadonlyArray<Pick<IStatuspageComponent, 'group_id' | 'id'>> = [
    ...['c-one', 'c-two'].map((id) => ({ id, group_id: null })),
    ...['c-in-1', 'c-in-2'].map((id) => ({ id, group_id: 'group1' })),
  ];

  private constructor(readonly subscribers: SubscriberWorld) {
    const { access } = subscribers;
    const { clock, server } = access;
    this.staging = new ImportStagingService(server.store, clock, new CountingRandom(9));
    this.importer = createStatusImport(server.store, {
      ...{ clock, httpRequester: this, guardedFetch: new FakeGuardedFetch() },
      contents: createStatusModule(access.parts).createContentServices(server.store),
      ...{ publishTarget: access.publishTarget, secretSource: new WebCryptoSecretSource() },
      random: new CountingRandom(5),
      reportFailure: (line): never => {
        throw new Error(line);
      },
    });
  }

  /** Opens a page with four components, of which `c-in-1` and `c-in-2` are in the group `group1`. */
  static async open(subscribers?: SubscriberWorld): Promise<InstatusPeopleWorld> {
    const world = new InstatusPeopleWorld(subscribers ?? (await SubscriberWorld.open()));
    await world.access.server.database.writeBatch([
      {
        sql: `INSERT INTO componentGroup (id, pageId, name, position, createdAt, updatedAt) VALUES ('group1', 'page', 'Group', 0, 0, 0)`,
        values: [],
      },
      ...world.components.map(({ group_id, id }) => ({
        sql: `INSERT INTO component (id, pageId, name, groupId, position, createdAt, updatedAt) VALUES (?1, 'page', ?1, ?2, 0, 0, 0)`,
        values: [id, group_id],
      })),
    ]);
    return world;
  }

  /** What it answers instead; `null` for the list. */
  answerFirst: (path: string) => IPeopleAnswer | null = () => null;

  get access(): AdminAccess {
    return this.subscribers.access;
  }

  close(): Promise<void> {
    return this.subscribers.close();
  }

  /** Answers for the API. */
  send({ url }: IMonitorHttpRequest): Promise<IMonitorHttpExchange> {
    const { origin, pathname, search, searchParams } = new URL(url);
    if (origin !== instatusTestApi.baseUrl) throw new Error(`A call to ${origin}.`);
    const path = `${pathname}${search}`;
    this.paths.push(path);
    const instead = this.answerFirst(path);
    const size = Number(searchParams.get('per_page'));
    const start = (Math.max(1, Number(searchParams.get('page'))) - 1) * size;
    const list = { status: 200, body: this.people.slice(start, start + size) };
    const { body, status } = instead ?? list;
    const bytes = new TextEncoder().encode(JSON.stringify(body));
    return Promise.resolve({ status, headers: {}, body: bytes, timeMs: 0, failure: null });
  }

  /** Reads the page, its components and its people afresh, in the order in which the reader of the account does. */
  async read(signal: AbortSignal = new AbortController().signal): Promise<IImportReading> {
    const { clock, server } = this.access;
    const missing = new ImportMissingService(server.store, this.staging, clock);
    const people = new InstatusPeopleReader(this.staging, missing, clock);
    const source: IImportSourceReader = {
      api: instatusTestApi,
      listPages: () => Promise.resolve([]),
      readAccount: async (run) => {
        await people.askAccess(run);
        await this.stageRest(run.importId);
        await people.read(run);
      },
    };
    const reader = new ImportReaderService(server.store.leases, this.staging, [source], {
      ...{ clock, httpRequester: this },
      pause: (durationMs): Promise<void> => {
        clock.advance(durationMs);
        // The real one waits here too, and lets others work.
        return new Promise((resolve) => setImmediate(resolve));
      },
    });
    return reader.read({
      ...{ source: ImportSource.instatus, pageId: this.pageId, apiKey: instatusKey, signal },
      finishedKeptMs: 0,
    });
  }

  /** Reads afresh and brings the people over. */
  async importPeople(choice?: OldSubscriberChoice): Promise<IImportedSubscribers> {
    const { importId } = await this.read();
    if (choice !== undefined) await this.importer.choices.save(importId, choice);
    return this.importer.subscribers.write(importId).finally(() => this.staging.discard(importId));
  }

  /** Reads afresh. @returns what the preview says, and the import. */
  async preview(): Promise<{ importId: string; report: IImportReport }> {
    const { importId } = await this.read();
    const report = await this.importer.previews.createReport(importId);
    if (report === null) throw new Error('There is no report.');
    return { importId, report };
  }

  query<TRow extends object>(sql: string): Promise<TRow[]> {
    return this.access.server.store.reader.readAll<TRow>({ sql, values: [] });
  }

  async write(sql: string): Promise<void> {
    await this.access.server.store.outsideWrites.write([{ sql, values: [] }]);
  }

  listSubscribers(): Promise<ISubscriberTestRow[]> {
    return this.query<ISubscriberTestRow>('SELECT * FROM subscriber ORDER BY address');
  }

  /** @returns who is here by email, by the name in their address. */
  async listNames(): Promise<string[]> {
    return (await this.listSubscribers()).map(({ address }) => address.replace('@example.com', ''));
  }

  /** @returns the hash of somebody's address. */
  async hash(name: string): Promise<string> {
    const [page] = await this.query<{ suppressionKey: string }>('SELECT suppressionKey FROM page');
    return hashSubscriberAddress(page?.suppressionKey ?? '', `${name}@example.com`);
  }

  /** Makes somebody one who chose here themselves. */
  makeOwn(name: string): Promise<void> {
    return this.write(
      `UPDATE subscriber SET consentJson = json_set(consentJson, '$.isOwn', json('true')) WHERE address = '${name}@example.com'`,
    );
  }

  /** @returns everything that an import of people can write. */
  readAll(): Promise<object[][]> {
    const tables = ['subscriber', 'subscriberComponent', 'suppression', 'notice', 'delivery'];
    return Promise.all(
      [...tables, 'importedRow', 'change'].map((table) =>
        this.query(`SELECT * FROM ${table} ORDER BY 1, 2`),
      ),
    );
  }

  /** Stages what the reader of the account brings beside the people. */
  private async stageRest(importId: string): Promise<void> {
    const state = ImportItemState.read;
    const page = { ...readRecorded<IStagedPage>('page'), id: this.pageId };
    const [component] = readRecorded<IStatuspageComponent[]>('components');
    const [group] = readRecorded<IStatuspageComponentGroup[]>('component-groups');
    if (component === undefined || group === undefined) throw new Error('Nothing was recorded.');
    await this.staging.save(importId, [
      { kind: ImportItemKind.page, externalId: this.pageId, state, document: page },
      {
        ...{ kind: ImportItemKind.componentGroup, externalId: 'group1', state },
        document: { ...group, id: 'group1' },
      },
      ...this.components.map((one) => ({
        ...{ kind: ImportItemKind.component, externalId: one.id, state },
        document: { ...component, ...one, group: false },
      })),
    ]);
  }
}
