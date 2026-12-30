import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { PublicEventState } from '../enums/public-event-state.enum.js';
import { PublishStage } from '../enums/publish-stage.enum.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IPublishDocument } from '../interfaces/i-publish-document.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishNote } from '../interfaces/i-publish-note.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IPublishPassServices } from '../interfaces/i-publish-pass-services.js';
import type { ISiteContent } from '../interfaces/i-site-content.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventRow } from '../interfaces/i-site-event-row.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteUpdateRow } from '../interfaces/i-site-update-row.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { readFileTime, toIncidentOpening } from '../services/emergency-fields.function.js';
import { describeNewIncident } from '../services/incident-opening.function.js';
import { PublishPassService } from '../services/publish-pass.service.js';
import { PublishStartService } from '../services/publish-start.service.js';
import { createPublishPassServices } from '../status-publish.module.js';
import { createStatusStore } from '../status-store.module.js';
import { fullDatabasePageId } from './full-database.spec-support.js';
import type { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import { toBody } from './publish-pass-fixture.spec-support.js';
import { CountingRandom, type SettableClock } from './status-store-fixture.spec-support.js';
import { type StepAction, SteppedWriter, toTextKey } from './stepped-writer.spec-support.js';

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
  /** The changes made without the admin that it has taken in, by the ids of their files. */
  taken: Map<string, EmergencyFile>;
}

/** @returns the bytes of a document whose names are in order, however it was made: a page is drawn by the names, too. */
function toSortedBody(document: ISiteModel | ISiteEvent): Uint8Array<ArrayBuffer> {
  return toBody(
    JSON.stringify(document, (_, value: unknown) =>
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([one], [other]) => (one < other ? -1 : 1)))
        : value,
    ),
  );
}

/** Draws the smallest page with a file of every kind that matters to two writers: a past page, the model, the front page. */
export const smallDocumentSource: ISiteDocumentSource = {
  createDocuments: (model: ISiteModel): Promise<IPublishDocument[]> =>
    Promise.resolve([
      ...model.events
        .filter(({ id }) => id !== openIncidentId)
        .map((event) => ({
          key: `incidents/${event.id}`,
          stage: PublishStage.pages,
          body: toSortedBody(event),
        })),
      { key: 'index.html', stage: PublishStage.front, body: toSortedBody(model) },
    ]),
  createOldDocuments: () => Promise.resolve([]),
};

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

/**
 * One publisher that takes a step only when it is told to.
 *
 * @remarks
 * Besides the calls to the public store, one write of a note and the beginning of the read of the page are steps.
 */
export class SteppedPublisher extends SteppedWriter {
  /**
   * @param store - the public store.
   * @param belief - what it reads its page from.
   * @param clock - the clock of the world.
   */
  constructor(
    store: InMemoryPublishTarget,
    private readonly belief: IBelief,
    private readonly clock: SettableClock,
  ) {
    super(store);
  }

  /** Runs a pass. */
  protected async run(): Promise<IPublishOutcome> {
    const parts = { clock: this.clock, random: new CountingRandom() };
    const settings = {
      pageId: fullDatabasePageId,
      publicUrl: 'https://status.example.com',
      generator: '9.9.9',
    };
    const store = createStatusStore(this.createDatabase(), parts);
    const target = this.createTarget();
    const services = createPublishPassServices(
      { store, target, settings, isEmergencyFile: null },
      smallDocumentSource,
      parts,
    );
    const stepped = {
      ...services,
      contents: this.createContents(services.contents),
      intakes: this.createIntake(target),
      standings: {
        assertNotBehind: (): Promise<number> => Promise.resolve(0),
      },
      notes: this.createNotes(),
    };
    const starts = new PublishStartService(stepped, this.clock);
    const pass = new PublishPassService({ ...stepped, starts }, this.clock, settings);
    return pass.publish();
  }

  /** Takes in the changes made without the admin one by one, without a database: the contract of the intake has real ones. */
  private createIntake(target: IPublishTarget): IPublishPassServices['intakes'] {
    const { taken } = this.belief;
    return {
      takeIn: async (_, { emergencyFileIds }): Promise<void> => {
        for (const id of emergencyFileIds.filter((storedId) => !taken.has(storedId))) {
          const file = await target.read(`emergency/${id}.json`);
          if (file !== null) taken.set(id, JSON.parse(file.text) as EmergencyFile);
        }
      },
      drainReports: () => [],
    };
  }

  /** Lets the page be read in one step, as its rows are all of one revision. */
  private createContents(
    contents: IPublishPassServices['contents'],
  ): IPublishPassServices['contents'] {
    const { taken } = this.belief;
    return {
      readContent: async (pageId, nowMs): Promise<ISiteContent> => {
        const content = await this.take(
          'read the page',
          () => {
            const key = `${this.belief.truth.mark} ${nowMs}`;
            const content = knownContents.get(key) ?? contents.readContent(pageId, nowMs);
            knownContents.set(key, content);
            return content;
          },
          () => this.belief.truth.mark,
          ({ belief }) => Promise.resolve(belief?.truth.mark ?? ''),
        );
        return addTakenFiles(content, [...taken.values()]);
      },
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
        toNoteAction(changes),
      );
    return {
      noteTakenIn: () => Promise.resolve(),
      readNote: (): Promise<IPublishNote> => {
        this.historyKey = toTextKey(`${this.historyKey} ${JSON.stringify(belief.note)}`);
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

/** Writes a note into any belief. */
function toNoteAction(changes: Partial<IPublishNote>): StepAction {
  return ({ belief }) => {
    if (belief !== null) belief.note = { ...belief.note, ...changes };
    return Promise.resolve('');
  };
}

/** The rows of an incident that was taken in. */
interface ITakenRows {
  row: ISiteEventRow;
  update: ISiteUpdateRow;
}

/** Adds the incidents opened without the admin to the content of the page, as if they were in the database. */
function addTakenFiles(content: ISiteContent, files: readonly EmergencyFile[]): ISiteContent {
  if (files.length === 0) return content;
  const { rows } = content;
  const opened = files.flatMap((file) =>
    file.action === EmergencyAction.openIncident
      ? [describeNewIncident(toIncidentOpening(file, file.fields), ChangeActorKind.emergency, 0)]
      : [],
  );
  const events = opened.map(({ id, name, startedAt: atMs, state, updates }): ITakenRows => {
    const text = updates[0]?.body ?? '';
    const times = { publishedAtMs: atMs, updatedAtMs: atMs, startedAtMs: atMs };
    const row = {
      ...{ id, kind: EventKind.incident, name, impact: IncidentImpact.none, ...times },
      ...{ state: state as string as PublicEventState, monitoringAtMs: null, resolvedAtMs: null },
      ...{ scheduledForMs: null, scheduledUntilMs: null },
      ...{ postmortemText: null, postmortemPublishedAtMs: null },
    };
    const update = {
      ...{ id: updates[0]?.id ?? '', eventId: id, state: row.state, text, displayAtMs: atMs },
      ...{ createdAtMs: atMs, editedAtMs: null, componentsJson: '[]' },
    };
    return { row, update };
  });
  const added = {
    page: { ...rows.page, revision: rows.page.revision + files.length },
    events: [...rows.events, ...events.map(({ row }) => row)].sort(
      (one, other) => other.startedAtMs - one.startedAtMs + (one.id < other.id ? -0.5 : 0.5),
    ),
    updates: [...rows.updates, ...events.map(({ update }) => update)],
    heldEmergencyIds: files.map(({ id }) => id).sort(),
  };
  const lastWrittenAtMs = Math.max(content.lastWrittenAtMs ?? 0, ...files.map(readFileTime));
  return { ...content, rows: { ...rows, ...added }, lastWrittenAtMs };
}

/** What was read of a file by its bytes, which copies of a store share. */
const knownDocuments = new WeakMap<Uint8Array, object>();

/** Reads a JSON file of the store. */
export function readJson<TDocument extends object>(
  store: InMemoryPublishTarget,
  key: string,
): TDocument {
  const file = store.files.get(key);
  if (file === undefined) throw new Error(`The store has no ${key}.`);
  const document =
    knownDocuments.get(file.bytes) ??
    (JSON.parse(new TextDecoder().decode(file.bytes)) as TDocument);
  knownDocuments.set(file.bytes, document);
  return document as TDocument;
}

/** Reads `publish.json`. */
export function readStoredManifest(store: InMemoryPublishTarget): IPublishManifest {
  return readJson<IPublishManifest>(store, 'publish.json');
}
