import type { IClock } from '@stainlex/writer-kit';

import {
  outsideContentColumns,
  outsideContentTables,
} from '../constants/outside-content-tables.constant.js';
import { DatabaseUnusableException } from '../exceptions/database-unusable.exception.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { ChangeLogService } from './change-log.service.js';
import { findUpdatedColumns, findWrittenTable } from './find-written-table.function.js';

/**
 * Writes what no reader of the page could see: sessions, people, keys, leases, the monitor's signals (F50, design part 1
 * §4.2).
 *
 * @remarks
 * It neither reads nor moves the page's revision, so nothing written here can make an incident post fail or retry. It
 * refuses a statement that writes anything else, the change log included, with a plain error, because that is a fault in
 * stainlex. Old lines of the log go through {@link deleteOldChanges} alone. Of the page's own tables it may update only the columns that note who was already told.
 */
export class OutsideWriteService {
  /**
   * @param database - the database.
   * @param changeLog - makes and reads the log's rows.
   * @param clock - the only source of now, for when a change was made.
   */
  constructor(
    private readonly database: IStatusDatabase,
    private readonly changeLog: ChangeLogService,
    private readonly clock: IClock,
  ) {}

  /**
   * Runs statements that need no log row, all or none.
   *
   * @param statements - inserts, updates and deletes outside the page content.
   * @returns how many rows each changed, in order; rejects with the cause, nothing written, when one fails.
   */
  async write(statements: readonly IStatusStatement[]): Promise<number[]> {
    statements.forEach(assertOutsideContent);
    return this.database.writeBatch(statements);
  }

  /**
   * Makes a change that belongs in the change log, such as an owner's to a person or a key, once.
   *
   * @param change - who does what to what.
   * @param statements - the statements that do it.
   * @returns the change as logged; for a repeated id, the record of the first request.
   * @throws {ChangeIdReusedException} when the id belongs to a different change.
   * @throws {DatabaseUnusableException} when the database failed; the change may be sent again with the same id.
   */
  async writeLogged(
    change: IChange,
    statements: readonly IStatusStatement[],
  ): Promise<IChangeRecord> {
    const atMs = this.clock.now().getTime();
    const record = this.changeLog.toRecord(change, { atMs, revision: null, replacedTexts: [] });
    statements.forEach(assertOutsideContent);
    try {
      await this.database.writeBatch([this.changeLog.toUnguardedInsert(record), ...statements]);
      return record;
    } catch (error) {
      if (error instanceof DatabaseUnusableException) throw error;
      const earlier = await this.changeLog.findEarlier(change);
      if (earlier === null) throw error;
      return earlier;
    }
  }

  /**
   * Deletes old lines of a page's change log: the one way in which a line ever goes (F50, design part 3 §16.4).
   *
   * @param pageId - the page.
   * @param untilMs - lines of this time and of before it go, but for those that something still goes by.
   * @param maxCount - the most lines to delete at once.
   * @returns how many went.
   */
  async deleteOldChanges(pageId: string, untilMs: number, maxCount: number): Promise<number> {
    const [deletedCount = 0] = await this.database.writeBatch([
      this.changeLog.toDeletion(pageId, untilMs, maxCount),
    ]);
    return deletedCount;
  }
}

/** Refuses a statement that writes page content or the change log, or of which nobody can say what it writes. */
function assertOutsideContent({ sql }: IStatusStatement): void {
  const table = findWrittenTable(sql) ?? '';
  const allowedColumns = outsideContentColumns.get(table);
  const isOutside =
    allowedColumns === undefined
      ? outsideContentTables.has(table)
      : findUpdatedColumns(sql)?.every((column) => allowedColumns.has(column)) === true;
  if (!isOutside) {
    throw new Error(
      `Only ContentWriteService writes page content, and nothing else the change log: ${sql}`,
    );
  }
}
