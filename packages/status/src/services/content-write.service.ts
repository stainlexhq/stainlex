import type { IClock } from '@stainlex/writer-kit';

import { DatabaseUnusableException } from '../exceptions/database-unusable.exception.js';
import { EditedMeanwhileException } from '../exceptions/edited-meanwhile.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IPageRevisionRow } from '../interfaces/i-page-revision-row.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ChangeLogService } from './change-log.service.js';

/** How often a write is tried again after another one came first. */
const maximumRetries = 3;

/**
 * Writes everything a reader of the page could see (F50, design part 1 §4.2). There is no other way to do it.
 *
 * @remarks
 * A database without `BEGIN` cannot read and write in one transaction, so each write is one batch that proves its own
 * premise. The page's revision is read first, then the state the plan needs; the batch's first statement fails unless the
 * page still has that revision. So the batch either takes effect on exactly the state the plan read, with its log row and
 * the next revision, or leaves nothing. The last statement checks that the page exists and that the plan left the revision
 * alone.
 *
 * An earlier request with the same id is looked for after a failure, and not before: a repeat cannot get past the log's
 * primary key, whatever else it meets on the way, so looking first would only cost every write a read.
 */
export class ContentWriteService {
  /**
   * @param database - the database.
   * @param reader - reads for the plans, and only reads.
   * @param changeLog - makes and reads the log's rows.
   * @param clock - the only source of now, for when a change was made.
   */
  constructor(
    private readonly database: IStatusDatabase,
    private readonly reader: IStatusReader,
    private readonly changeLog: ChangeLogService,
    private readonly clock: IClock,
  ) {}

  /**
   * Makes one change to the page, once, however often it is asked to.
   *
   * @param contentWrite - the change, what its maker saw, and the plan that turns the present state into statements.
   * @returns the change as logged; for a repeated id, the record of the first request.
   * @throws {EditedMeanwhileException} when the same thing was changed since the maker looked, or the page changed again
   *   during every retry.
   * @throws {ChangeIdReusedException} when the id belongs to a different change.
   * @throws {DatabaseUnusableException} when the database failed; the change may be sent again with the same id.
   */
  async write(contentWrite: IContentWrite): Promise<IChangeRecord> {
    for (let attempt = 0; attempt <= maximumRetries; attempt += 1) {
      const record = await this.attemptWrite(contentWrite);
      if (record !== null) return record;
    }
    throw new EditedMeanwhileException(contentWrite.change.writtenTexts, []);
  }

  /**
   * Tries once.
   *
   * @param contentWrite - the write.
   * @returns the change's record, this request's or the first one's; `null` when another write came first and it is worth
   *   trying again; rejects with why the change cannot be made.
   */
  private async attemptWrite(contentWrite: IContentWrite): Promise<IChangeRecord | null> {
    const { change } = contentWrite;
    const revision = await this.readRevision(change.pageId);
    try {
      await this.assertNotEditedMeanwhile(contentWrite, revision);
      return await this.writeAt(contentWrite, revision);
    } catch (error) {
      if (error instanceof DatabaseUnusableException) throw error;
      const earlier = await this.changeLog.findEarlier(change);
      if (earlier !== null) return earlier;
      // A plan's own refusal counts only if the state it read held still, so it too is tried again.
      const isFinal =
        error instanceof EditedMeanwhileException ||
        (await this.readRevision(change.pageId)) === revision;
      if (isFinal) throw error;
      return null;
    }
  }

  /**
   * Plans the write from the present state and runs it as one batch.
   *
   * @param contentWrite - the write.
   * @param revision - the page's revision, read before anything the plan reads.
   * @returns the change as logged; rejects, nothing written, when any statement fails, the guard's included.
   */
  private async writeAt(contentWrite: IContentWrite, revision: number): Promise<IChangeRecord> {
    const { change } = contentWrite;
    const atMs = this.clock.now().getTime();
    const plan = await contentWrite.plan({ reader: this.reader, atMs });
    const record: IChangeRecord = {
      ...change,
      atMs,
      revision: revision + 1,
      replacedTexts: plan.replacedTexts,
    };
    await this.database.writeBatch([
      this.changeLog.toGuardedInsert(record),
      { sql: 'UPDATE page SET revision = revision + 1 WHERE id = ?1', values: [change.pageId] },
      ...plan.statements,
      this.changeLog.toRevisionCheck(record),
    ]);
    return record;
  }

  /**
   * Refuses a write whose maker looked at something that has changed since.
   *
   * @param contentWrite - the write.
   * @param revision - the page's revision now.
   * @throws {EditedMeanwhileException} with the maker's texts and the changes in between.
   */
  private async assertNotEditedMeanwhile(
    { change, seenRevision }: IContentWrite,
    revision: number,
  ): Promise<void> {
    if (seenRevision === null || seenRevision === revision) return;
    const changesMeanwhile = await this.changeLog.readChangesSince(change, seenRevision);
    // A form opened before a restore can be ahead of the page; then nobody can say what changed.
    if (changesMeanwhile.length > 0 || seenRevision > revision) {
      throw new EditedMeanwhileException(change.writtenTexts, changesMeanwhile);
    }
  }

  /** @returns the page's revision; 0 for a page that does not exist yet. */
  private async readRevision(pageId: string): Promise<number> {
    const [row] = await this.reader.readAll<IPageRevisionRow>({
      sql: 'SELECT revision FROM page WHERE id = ?1',
      values: [pageId],
    });
    return row?.revision ?? 0;
  }
}
