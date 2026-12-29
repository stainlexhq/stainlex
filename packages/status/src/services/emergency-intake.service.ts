import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IClock } from '@stainlex/writer-kit';

import { emergencyFaults } from '../constants/emergency-faults.constant.js';
import { EmergencyEntryState } from '../enums/emergency-entry-state.enum.js';
import type {
  IEmergencyDocument,
  IEmergencyFileContext,
} from '../interfaces/i-emergency-document.js';
import type { IKnownEntryRow } from '../interfaces/i-emergency-entry.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IPageRevisionRow } from '../interfaces/i-page-revision-row.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStoreListing } from '../interfaces/i-store-listing.js';
import type { EmergencyChangeService } from './emergency-change.service.js';
import { orderEmergencyFiles } from './emergency-fields.function.js';
import type { EmergencyFileService } from './emergency-file.service.js';
import { describeMisfit, isPassingFault } from './emergency-refusal.function.js';

/** How many files are read at a time. */
const batchSize = 8;

/** The most the database keeps of a file that cannot be read: enough for a person to see what it is. */
const keptTextLength = 20_000;

/**
 * Takes the changes that were made without the admin into the database, before the page is drawn (F50, design part 1 §5.4).
 *
 * @remarks
 * **Nothing is dropped, and nothing holds up the files after it.** What does not fit waits as a conflict. It is reported once,
 * and tried again when the page has changed or a new file has come, since either can make it fit.
 *
 * It may be stopped anywhere: each file is one write. Run it under the lease of publishing.
 */
export class EmergencyIntakeService {
  /** The files that waited after the last pass. A stored file never changes. */
  private waiting: ReadonlyMap<string, IEmergencyDocument> = new Map();

  /** The files and the revision of the page after the last try. While both are the same, no other outcome is possible. */
  private lastTried = '';

  /** What nobody was told yet, because no pass has got to its end since. */
  private readonly reports: IDiagnostic[] = [];

  /**
   * @param store - holds what was taken in.
   * @param files - reads the files.
   * @param changes - writes one file into the database.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly files: Pick<EmergencyFileService, 'readDocument'>,
    private readonly changes: EmergencyChangeService,
    private readonly clock: IClock,
  ) {}

  /**
   * Takes in every file that is new, and tries those again that wait.
   *
   * @param pageId - the page.
   * @param listing - what the store holds.
   * @throws {PublishFailedException} when the store cannot be read.
   * @throws {DatabaseUnusableException} when the database fails.
   * @throws {EditedMeanwhileException} when the page kept changing. The next pass goes on where this one stopped.
   */
  async takeIn(
    pageId: string,
    { emergencyFileIds: fileIds, files }: Pick<IStoreListing, 'emergencyFileIds' | 'files'>,
  ): Promise<void> {
    if (fileIds.length === 0 || (await this.describeState(pageId, fileIds)) === this.lastTried) {
      return;
    }
    const known = await this.readKnownEntries(fileIds);
    const openIds = fileIds.filter((id) => isOpen(known.get(id)));
    const documents = await this.readDocuments(openIds, { pageId, files });
    this.waiting = new Map(documents.map((document) => [document.id, document]));

    for (const { fault, file, id, text } of documents) {
      const keptText = JSON.stringify(text.slice(0, keptTextLength));
      if (file === null) await this.noteConflict(known.get(id), id, keptText, fault);
    }
    await this.takeInFiles(pageId, documents, known);
    this.lastTried = await this.describeState(pageId, fileIds);
  }

  /** Takes in the files that count, in their order. */
  private async takeInFiles(
    pageId: string,
    documents: readonly IEmergencyDocument[],
    known: ReadonlyMap<string, IKnownEntryRow>,
  ): Promise<void> {
    const files = documents.flatMap(({ file }) => (file === null ? [] : [file]));
    let takenCount = 0;
    for (const file of orderEmergencyFiles(files)) {
      if (await this.takeInFile(pageId, file, known.get(file.id))) takenCount += 1;
    }
    if (takenCount > 0) this.reports.unshift(buildTakenIn(takenCount));
  }

  /** @returns what the team should hear of since this was last asked. */
  drainReports(): IDiagnostic[] {
    return this.reports.splice(0);
  }

  /** @returns whether something of a file is on the page now that was not before. */
  private async takeInFile(
    pageId: string,
    file: EmergencyFile,
    row: IKnownEntryRow | undefined,
  ): Promise<boolean> {
    try {
      const reason = await this.changes.write(pageId, file);
      if (reason !== null) this.reports.push(buildConflict(file.id, reason, true));
      return true;
    } catch (error) {
      if (isPassingFault(error)) throw error;
      await this.noteConflict(row, file.id, JSON.stringify(file), describeMisfit(error));
      return false;
    }
  }

  /** Notes that a file waits, and why, unless that is known. */
  private async noteConflict(
    row: IKnownEntryRow | undefined,
    id: string,
    documentJson: string,
    reason: string,
  ): Promise<void> {
    if (row?.reason === reason) return;
    await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO emergencyEntry (id, state, reason, documentJson, seenAt) VALUES (?1, 'conflict', ?2, ?3, ?4)
  ON CONFLICT (id) DO UPDATE SET reason = excluded.reason, documentJson = excluded.documentJson
  WHERE emergencyEntry.state = 'conflict'`,
        values: [id, reason, documentJson, this.clock.now().getTime()],
      },
    ]);
    this.reports.push(buildConflict(id, reason, false));
  }

  /** @returns all that the outcome of a try depends on, as a text. */
  private async describeState(pageId: string, fileIds: readonly string[]): Promise<string> {
    const [page] = await this.store.reader.readAll<IPageRevisionRow>({
      sql: 'SELECT revision FROM page WHERE id = ?1',
      values: [pageId],
    });
    return `${String(page?.revision ?? 0)} ${fileIds.join(' ')}`;
  }

  /** Reads what the database knows of the files. */
  private async readKnownEntries(
    fileIds: readonly string[],
  ): Promise<ReadonlyMap<string, IKnownEntryRow>> {
    if (fileIds.length === 0) return new Map();
    const rows = await this.store.reader.readAll<IKnownEntryRow>({
      sql: `SELECT id, state, reason, EXISTS (SELECT 1 FROM change WHERE change.id = emergencyEntry.id) AS isWritten
  FROM emergencyEntry WHERE id IN (SELECT value FROM json_each(?1))`,
      values: [JSON.stringify(fileIds)],
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Reads files, those that waited from memory. One that is gone was taken in by another process, or deleted by hand. */
  private async readDocuments(
    ids: readonly string[],
    context: IEmergencyFileContext,
  ): Promise<IEmergencyDocument[]> {
    const documents: Array<IEmergencyDocument | null> = [];
    for (let start = 0; start < ids.length; start += batchSize) {
      const batch = ids.slice(start, start + batchSize);
      const read = batch.map(
        async (id) => this.waiting.get(id) ?? (await this.files.readDocument(id, context)),
      );
      documents.push(...(await Promise.all(read)));
    }
    return documents.filter((document) => document !== null);
  }
}

/**
 * @returns whether a file is still to be tried: it is new, or waits and was never written. One that was dated far ahead needs a
 *   person from then on, or it would get on the page by itself once its time has come.
 */
function isOpen(row: IKnownEntryRow | undefined): boolean {
  if (row === undefined) return true;
  const { isWritten, reason, state } = row;
  return (
    state === EmergencyEntryState.conflict &&
    isWritten === 0 &&
    reason !== emergencyFaults.tooFarAhead
  );
}

/** @returns the note that changes were added. */
function buildTakenIn(count: number): IDiagnostic {
  const changes = count === 1 ? '1 change' : `${String(count)} changes`;
  return buildReport(
    'Status/EmergencyTakenIn',
    DiagnosticSeverity.note,
    `${changes} made without the admin ${count === 1 ? 'is' : 'are'} in the database now. Subscribers were not told.`,
  );
}

/** @returns the report of a file that waits for a person. */
function buildConflict(id: string, reason: string, isOnPage: boolean): IDiagnostic {
  const place = isOnPage ? 'Its text is on the page.' : 'It is not on the page.';
  return buildReport(
    'Status/EmergencyConflict',
    DiagnosticSeverity.error,
    `The change ${id}, made without the admin, could not be added as it is, because ${reason} ${place} Open the change log in the admin and decide about it.`,
  );
}

function buildReport(
  code: IDiagnostic['code'],
  severity: DiagnosticSeverity,
  message: string,
): IDiagnostic {
  const location = { spec: null, config: null, surface: null };
  return { code, severity, message, location, target: null, fix: null };
}
