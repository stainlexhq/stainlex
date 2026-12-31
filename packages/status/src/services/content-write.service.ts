import { DatabaseUnusableException } from '../exceptions/database-unusable.exception.js';
import { EditedMeanwhileException } from '../exceptions/edited-meanwhile.exception.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWriteCondition } from '../interfaces/i-content-write-condition.js';
import type { IContentWritePlan } from '../interfaces/i-content-write-plan.js';
import type { IPageRevisionRow } from '../interfaces/i-page-revision-row.js';
import type { IStatusModuleParts } from '../interfaces/i-status-module-parts.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ChangeLogService } from './change-log.service.js';
import { findWrittenTable } from './find-written-table.function.js';
import { createStatusId } from './status-id.function.js';

/** How often a write is tried again after another one came first. */
const maximumRetries = 3;

/** The longest wait before the first retry; it doubles with each one. */
const firstRetryWaitMs = 20;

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
 * Writes of one service wait for each other in a queue, so on one server nobody is refused for being second. The retries
 * are for other processes. On Workers, where one request may not wait for another's, each request has a store of its own.
 *
 * An earlier request with the same id is looked for after a failure, and not before: a repeat cannot get past the log's
 * primary key, whatever else it meets on the way, so looking first would only cost every write a read.
 */
export class ContentWriteService {
  /** Settles when the last write in the queue is over, and never rejects. */
  private queueEnd: Promise<unknown> = Promise.resolve();

  /**
   * @param database - the database.
   * @param reader - reads for the plans, and only reads.
   * @param changeLog - makes and reads the log's rows.
   * @param parts - the clock, for when a change was made, and the randomness that spreads the retries and makes the marks.
   */
  constructor(
    private readonly database: IStatusDatabase,
    private readonly reader: IStatusReader,
    private readonly changeLog: ChangeLogService,
    private readonly parts: IStatusModuleParts,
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
  write(contentWrite: IContentWrite): Promise<IChangeRecord> {
    const writing = this.queueEnd.then(() => this.writeWithRetries(contentWrite));
    this.queueEnd = writing.catch(() => undefined);
    return writing;
  }

  /**
   * Tries until the write is done, refused, or was overtaken too often.
   *
   * @param contentWrite - the write.
   * @returns the change's record.
   */
  private async writeWithRetries(contentWrite: IContentWrite): Promise<IChangeRecord> {
    for (let retry = 0; retry <= maximumRetries; retry += 1) {
      if (retry > 0) await this.waitBeforeRetry(retry);
      const record = await this.attemptWrite(contentWrite);
      if (record !== null) return record;
    }
    throw new EditedMeanwhileException(contentWrite.change.writtenTexts, [], true);
  }

  /** Waits a short random time, so that two servers that met do not meet again. */
  private waitBeforeRetry(retry: number): Promise<void> {
    const waitMs = this.parts.random.nextFloat() * firstRetryWaitMs * 2 ** (retry - 1);
    return new Promise((resolve) => {
      setTimeout(resolve, waitMs);
    });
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
    // Read before anything the plan reads: this order is what makes the guard prove the plan's premise.
    const revision = await this.readRevision(change.pageId);
    let conditions: readonly IContentWriteCondition[] = [];
    try {
      await this.assertNotEditedMeanwhile(contentWrite, revision);
      const atMs = this.parts.clock.now().getTime();
      const plan = await contentWrite.plan({ reader: this.reader, atMs });
      conditions = plan.conditions ?? [];
      return await this.writePlan(change, plan, { atMs, revision: revision + 1 });
    } catch (error) {
      if (error instanceof DatabaseUnusableException) throw error;
      const earlier = await this.changeLog.findEarlier(change);
      if (earlier !== null) return earlier;
      // A plan's own refusal counts only if the state it read held still, so it too is tried again.
      const isFinal =
        error instanceof EditedMeanwhileException ||
        (await this.isUnmoved(change.pageId, revision, conditions));
      if (isFinal) throw error;
      return null;
    }
  }

  /**
   * Runs a planned write as one batch.
   *
   * @param change - the change.
   * @param plan - what to write, and what must still hold.
   * @param moment - the change's time, and the revision it makes.
   * @returns the change as logged; rejects, nothing written, when any statement fails, the guard's included.
   */
  private async writePlan(
    change: IChange,
    { statements, conditions = [], replacedTexts, writtenTexts }: IContentWritePlan,
    moment: Pick<IChangeRecord, 'atMs' | 'revision'>,
  ): Promise<IChangeRecord> {
    const told = { ...change, writtenTexts: writtenTexts ?? change.writtenTexts };
    const record = this.changeLog.toRecord(told, { ...moment, replacedTexts });
    statements.forEach(assertLeavesLogAlone);
    // The change's id may be a text of whoever sent it, such as an `Idempotency-Key`, so what is published has another name.
    const mark = createStatusId(this.parts.random);
    await this.database.writeBatch([
      this.changeLog.toGuardedInsert(record, mark),
      ...conditions.map((condition) => this.changeLog.toConditionCheck(record.id, condition)),
      { sql: 'UPDATE page SET revision = revision + 1 WHERE id = ?1', values: [record.pageId] },
      ...statements,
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

  /**
   * Tells whether what a failed attempt relied on is still so: then the failure is the write's own.
   *
   * @param pageId - the page.
   * @param revision - the revision the attempt read.
   * @param conditions - the conditions of its plan.
   * @returns whether the page has that revision and every condition holds.
   */
  private async isUnmoved(
    pageId: string,
    revision: number,
    conditions: readonly IContentWriteCondition[],
  ): Promise<boolean> {
    if ((await this.readRevision(pageId)) !== revision) return false;
    const answers = await Promise.all(
      conditions.map(({ sql, values }) =>
        this.reader.readAll({ sql: `SELECT 1 WHERE ${sql}`, values }),
      ),
    );
    return answers.every((rows) => rows.length > 0);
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

/** Refuses a plan's statement that writes the change log, or of which nobody can say what it writes. */
function assertLeavesLogAlone({ sql }: IStatusStatement): void {
  const table = findWrittenTable(sql);
  if (table === null || table.toLowerCase() === 'change') {
    throw new Error(`A plan writes no log row, and only tables that can be read from it: ${sql}`);
  }
}
