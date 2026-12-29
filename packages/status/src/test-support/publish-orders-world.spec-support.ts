import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IPublishDocument } from '../interfaces/i-publish-document.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishNote } from '../interfaces/i-publish-note.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IPublishPassServices } from '../interfaces/i-publish-pass-services.js';
import type { ISiteContent } from '../interfaces/i-site-content.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { PublishPassService } from '../services/publish-pass.service.js';
import { PublishStartService } from '../services/publish-start.service.js';
import { createPublishPassServices } from '../status-publish.module.js';
import { createStatusStore } from '../status-store.module.js';
import { fullDatabasePageId } from './full-database.spec-support.js';
import type { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import { toBody } from './publish-pass-fixture.spec-support.js';
import { CountingRandom, type SettableClock } from './status-store-fixture.spec-support.js';

/** The incident that is open. Its name tells one truth from another. */
export const openIncidentId = 'outage000001';

/** The one incident with a page of its own on the small page. It is over, so its page has no serial number. */
export const pastIncidentId = 'slowreports1';

/** One page as it stands in the database at one time: its rows never change, so that a test can start again and again. */
export interface IPageTruth {
  /** What tells its pages from those of the other truth: the name of the open incident. */
  mark: string;
  /** The database. */
  database: IStatusDatabase;
}

/** What one publisher believes, and where it notes its passes; two servers share one, others have one each. */
export interface IBelief {
  /** The page as it is now. */
  truth: IPageTruth;
  /** The row of `publication`. */
  note: IPublishNote;
}

/** Draws the smallest page with a file of every kind that matters to two writers: a past page, the model, the front page. */
const smallDocumentSource: ISiteDocumentSource = {
  createDocuments: (model: ISiteModel): Promise<IPublishDocument[]> =>
    Promise.resolve([
      ...model.events
        .filter(({ id }) => id === pastIncidentId)
        .map((event) => ({
          key: `incidents/${pastIncidentId}`,
          stage: PublishStage.pages,
          body: toBody(JSON.stringify(event)),
        })),
      { key: 'index.html', stage: PublishStage.front, body: toBody(JSON.stringify(model)) },
    ]),
  createOldDocuments: () => Promise.resolve([]),
};

/** Gives equal texts equal numbers, in every run. */
const textNumbers = new Map<string, number>();

/** @returns the number of a text. */
function toTextNumber(text: string): number {
  const known = textNumbers.get(text);
  if (known !== undefined) return known;
  textNumbers.set(text, textNumbers.size);
  return textNumbers.size - 1;
}

/** The content of a page by its truth and the time, worked out once: the 90 days take longer than all the rest of a pass. */
const knownContents = new Map<string, Promise<ISiteContent>>();

/** What the queries on the page's rows gave, by database, query and values. */
const knownRows = new Map<IStatusDatabase, Map<string, Promise<unknown[]>>>();

/** @returns the rows of a query on a truth, asked of its database once. */
function readKnownRows<TRow>(
  { database }: IPageTruth,
  statement: IStatusStatement,
): Promise<TRow[]> {
  const rowsByQuery = knownRows.get(database) ?? new Map<string, Promise<unknown[]>>();
  knownRows.set(database, rowsByQuery);
  const query = JSON.stringify(statement);
  const rows = rowsByQuery.get(query) ?? database.readAll<unknown>(statement);
  rowsByQuery.set(query, rows);
  return rows as Promise<TRow[]>;
}

/** What a publisher and the test wait for each other with. */
interface IStepGate {
  /** Lets the publisher take the step it waits for. */
  release: () => void;
  /** Tells the test that the publisher is at its next step, or at its end. */
  noteArrival: () => void;
  /** Tells the test that the pass failed. */
  noteFailure: (reason: unknown) => void;
}

/**
 * One publisher that takes a step only when it is told to.
 *
 * @remarks
 * A step is one call to the public store, one write of a note, or the beginning of the read of the page. All a publisher
 * does between two steps is its own business, so these are all the points at which the order of two can matter.
 */
export class SteppedPublisher {
  /** Stands for all it has seen that it still knows: with the same number it goes on in the same way. */
  historyNumber = 0;

  /** How the pass ended; `null` while it runs. */
  outcome: IPublishOutcome | null = null;

  /** The numbers its rounds took. This is all that a round knows of those before it. */
  private readonly ownSerialKeys: string[] = [];

  private lastStep = '';

  private readonly gate: IStepGate = {
    release: () => undefined,
    noteArrival: () => undefined,
    noteFailure: () => undefined,
  };

  /**
   * @param store - the public store.
   * @param belief - what it reads its page from.
   * @param clock - the clock of the world.
   */
  constructor(
    private readonly store: InMemoryPublishTarget,
    private readonly belief: IBelief,
    private readonly clock: SettableClock,
  ) {}

  /** Whether it can take a step. */
  get canStep(): boolean {
    return this.outcome === null;
  }

  /** Begins a pass, and waits for its first step. */
  async begin(): Promise<void> {
    const arrival = this.waitForArrival();
    const parts = { clock: this.clock, random: new CountingRandom() };
    const settings = {
      pageId: fullDatabasePageId,
      publicUrl: 'https://status.example.com',
      generator: '9.9.9',
    };
    const store = createStatusStore(this.createDatabase(), parts);
    const services = createPublishPassServices(
      { store, target: this.createTarget(), settings },
      smallDocumentSource,
      parts,
    );
    const stepped = {
      ...services,
      contents: this.createContents(services.contents),
      notes: this.createNotes(),
    };
    const starts = new PublishStartService(stepped, this.clock);
    void new PublishPassService({ ...stepped, starts }, this.clock, settings).publish().then(
      (outcome) => {
        this.outcome = outcome;
        this.historyNumber = toTextNumber(JSON.stringify(outcome));
        this.gate.noteArrival();
      },
      (reason: unknown) => {
        this.gate.noteFailure(reason);
      },
    );
    await arrival;
  }

  /** Takes one step, and waits until it is at the next one or at its end. */
  async step(): Promise<void> {
    const arrival = this.waitForArrival();
    this.gate.release();
    await arrival;
  }

  private waitForArrival(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.gate.noteArrival = resolve;
      this.gate.noteFailure = reject;
    });
  }

  /** Waits to be told to take a step, takes it, and remembers what came of it. */
  private async take<T>(
    name: string,
    run: () => T | Promise<T>,
    describe: (answer: T) => string,
  ): Promise<T> {
    await new Promise<void>((resolve) => {
      this.gate.release = resolve;
      this.gate.noteArrival();
    });
    const answer = await run();
    const isNewRound = name === 'read publish.json' && !this.lastStep.startsWith('write passes/');
    if (isNewRound) this.historyNumber = toTextNumber(this.ownSerialKeys.join());
    this.lastStep = name;
    this.historyNumber = toTextNumber(`${this.historyNumber} ${name} ${describe(answer)}`);
    return answer;
  }

  private createTarget(): IPublishTarget {
    return {
      read: (key) =>
        this.take(
          `read ${key}`,
          () => this.store.read(key),
          (file) => file?.entityTag ?? '',
        ),
      // No step of a pass: it lists the team's images and never reads one.
      readBytes: (key) => this.store.readBytes(key),
      list: (prefix) =>
        this.take(
          `list ${prefix}`,
          () => this.store.list(prefix),
          (files) => files.map(({ entityTag, key }) => `${key} ${entityTag}`).join(),
        ),
      write: (key, body, options) =>
        this.take(
          `write ${key}`,
          async () => {
            if ((await this.store.write(key, body, options)) === null) return null;
            if (key.startsWith('passes/')) this.ownSerialKeys.push(key);
            return this.nameVersion(key, body);
          },
          String,
        ),
      delete: (key) =>
        this.take(
          `delete ${key}`,
          () => this.store.delete(key),
          () => '',
        ),
    };
  }

  /** Gives a written file the tag S3 and a folder give it, which stands for its bytes: so equal stores look equal. */
  private nameVersion(key: string, body: Uint8Array): string {
    const entityTag = `"${toTextNumber(new TextDecoder().decode(body))}"`;
    const file = this.store.files.get(key);
    if (file !== undefined) file.entityTag = entityTag;
    return entityTag;
  }

  /** Lets the page be read in one step, as its rows are all of one revision. */
  private createContents(
    contents: IPublishPassServices['contents'],
  ): IPublishPassServices['contents'] {
    return {
      readContent: (pageId, nowMs) =>
        this.take(
          'read the page',
          () => {
            const key = `${this.belief.truth.mark} ${nowMs}`;
            const content = knownContents.get(key) ?? contents.readContent(pageId, nowMs);
            knownContents.set(key, content);
            return content;
          },
          () => this.belief.truth.mark,
        ),
    };
  }

  /** Keeps the notes of the passes without a database; the contract of the pass tests them on real ones. */
  private createNotes(): IPublishPassServices['notes'] {
    const { belief } = this;
    const write = (changes: Partial<IPublishNote>): Promise<void> =>
      this.take(
        'write the note',
        () => {
          belief.note = { ...belief.note, ...changes };
        },
        () => '',
      );
    return {
      readNote: (): Promise<IPublishNote> => {
        this.historyNumber = toTextNumber(`${this.historyNumber} ${JSON.stringify(belief.note)}`);
        return Promise.resolve(belief.note);
      },
      noteStart: (_, serial) => write({ serial, passStartedAt: this.clock.nowMs }),
      noteEnd: (_, publishedRevision) => write({ publishedRevision, passStartedAt: null }),
    };
  }

  /** Lets old files be looked up. Everything a publisher writes to its database is a note. */
  private createDatabase(): IStatusDatabase {
    return {
      readAll: <TRow>(statement: IStatusStatement): Promise<TRow[]> =>
        readKnownRows<TRow>(this.belief.truth, statement),
      writeBatch: () => Promise.reject(new Error('Nobody writes here.')),
      backUp: () => Promise.reject(new Error('Nobody backs up here.')),
    };
  }
}

/** What was read of a file by its tag, as equal tags are equal bytes. */
const knownDocuments = new Map<string, unknown>();

/** Reads a JSON file of the store. */
export function readJson<TDocument>(store: InMemoryPublishTarget, key: string): TDocument {
  const file = store.files.get(key);
  if (file === undefined) throw new Error(`The store has no ${key}.`);
  const document: unknown =
    knownDocuments.get(file.entityTag) ?? JSON.parse(new TextDecoder().decode(file.bytes));
  knownDocuments.set(file.entityTag, document);
  return document as TDocument;
}

/** Reads `publish.json`. */
export function readStoredManifest(store: InMemoryPublishTarget): IPublishManifest {
  return readJson<IPublishManifest>(store, 'publish.json');
}
