import { ChangeIdReusedException } from '../exceptions/change-id-reused.exception.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IChangeDetail } from '../interfaces/i-change-detail.js';
import type { IChangeListQuery } from '../interfaces/i-change-list-query.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeRow } from '../interfaces/i-change-row.js';
import type { IContentWriteCondition } from '../interfaces/i-content-write-condition.js';
import type { IListedChange } from '../interfaces/i-listed-change.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** The columns of an {@link IChangeRow}, in the order an insert numbers its values. */
const rowColumns = 'id, pageId, at, actorKind, actorId, action, targetKind, targetId, detailJson';

/**
 * Reads the change log, and makes the statements that write it (F50, design part 1 §4.2, appendix §A, table `change`).
 *
 * @remarks
 * It writes nothing itself: a log row only means something in the batch of the change it records, which
 * `ContentWriteService` and `OutsideWriteService` run.
 */
export class ChangeLogService {
  /** @param reader - reads the log. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Finds the first request of a change that was sent again.
   *
   * @param change - the change as it was sent now.
   * @returns the record of the first one; `null` when no change has the id.
   * @throws {ChangeIdReusedException} when the id belongs to another maker's change, or to one that did or said something
   *   else.
   */
  async findEarlier(change: IChange): Promise<IChangeRecord | null> {
    const [row] = await this.reader.readAll<IChangeRow>({
      sql: `SELECT ${rowColumns} FROM change WHERE id = ?1`,
      values: [change.id],
    });
    if (row === undefined) return null;
    const earlier = this.readRecord(row);
    const isSameTarget = earlier.target.id === change.target.id || change.target.isNew === true;
    if (!isSameTarget || describeRequest(earlier) !== describeRequest(change)) {
      throw new ChangeIdReusedException();
    }
    return earlier;
  }

  /**
   * Tells whether a change was made to a thing.
   *
   * @param change - the change's id, the page and the thing.
   * @returns whether the log has it. It reads one row, however long the thing's history is.
   */
  async hasChange({
    id,
    pageId,
    target,
  }: Pick<IChange, 'id' | 'pageId' | 'target'>): Promise<boolean> {
    const rows = await this.reader.readAll<Pick<IChangeRow, 'id'>>({
      sql: 'SELECT id FROM change WHERE id = ?1 AND pageId = ?2 AND targetKind = ?3 AND targetId = ?4',
      values: [id, pageId, target.kind, target.id],
    });
    return rows.length > 0;
  }

  /**
   * Lists what was done to one thing after a revision of its page.
   *
   * @param change - a change to the same thing, which names the page and the target.
   * @param revision - the page's revision the maker of that change saw; 0 for all that was ever done to it.
   * @returns the content changes after it, oldest first.
   */
  async readChangesSince(
    change: Pick<IChange, 'pageId' | 'target'>,
    revision: number,
  ): Promise<IChangeRecord[]> {
    const rows = await this.reader.readAll<IChangeRow>({
      sql: `SELECT ${rowColumns} FROM change
  WHERE pageId = ?1 AND targetKind = ?2 AND targetId = ?3 AND json_extract(detailJson, '$.revision') > ?4
  ORDER BY json_extract(detailJson, '$.revision')`,
      values: [change.pageId, change.target.kind, change.target.id, revision],
    });
    return rows.map((row) => this.readRecord(row));
  }

  /**
   * Lists the log of a page, the newest first. What was done before the page was set up belongs to no page yet, and is in
   * the list too.
   *
   * @remarks
   * Each half reads its own stretch of `changeByTime` and stops at the limit, so a long log costs no more than a short one.
   *
   * @param pageId - the page.
   * @param query - which changes.
   * @returns the changes.
   */
  async list(
    pageId: string,
    { targetKinds, limit, after }: IChangeListQuery,
  ): Promise<IListedChange[]> {
    const toHalf = (page: string): string => `SELECT * FROM (
    SELECT rowid AS place, ${rowColumns} FROM change
    WHERE pageId = ${page} AND targetKind IN (SELECT value FROM json_each(?2)) AND (at, rowid) < (?3, ?4)
    ORDER BY at DESC, rowid DESC LIMIT ?5)`;
    const { atMs, place } = after ?? { atMs: Number.MAX_SAFE_INTEGER, place: 0 };
    const rows = await this.reader.readAll<IChangeRow & Pick<IListedChange, 'place'>>({
      sql: `${toHalf('?1')} UNION ALL ${toHalf("''")} ORDER BY at DESC, place DESC LIMIT ?5`,
      values: [pageId, JSON.stringify(targetKinds), atMs, place, limit],
    });
    return rows.map((row) => ({ ...this.readRecord(row), place: row.place }));
  }

  /**
   * Makes the record of a change that is about to be written.
   *
   * @param change - the change as its maker describes it.
   * @param outcome - what writing it adds.
   * @returns the record, the same as reading it back gives.
   */
  toRecord(
    { id, pageId, actor, action, target, writtenTexts }: IChange,
    outcome: Omit<IChangeRecord, keyof IChange>,
  ): IChangeRecord {
    const { kind, id: targetId } = target;
    return { id, pageId, actor, action, target: { kind, id: targetId }, writtenTexts, ...outcome };
  }

  /**
   * Makes a statement that fails its batch unless a condition holds, for a content write after its log row.
   *
   * @param changeId - the id of the change in the same batch.
   * @param condition - the condition, its placeholders from `?1`.
   * @returns an update that writes NULL to `guard` when the condition does not hold.
   */
  toConditionCheck(changeId: string, { sql, values }: IContentWriteCondition): IStatusStatement {
    return {
      sql: `UPDATE change SET guard = (SELECT 1 WHERE ${sql}) WHERE id = ?${String(values.length + 1)}`,
      values: [...values, changeId],
    };
  }

  /**
   * Makes the first statement of a content write: the log row that lets the rest of the batch through.
   *
   * @param record - the change, with the revision it makes.
   * @param mark - what `publish.json` calls the change: random, and never anything a caller sent.
   * @returns an insert whose `guard` is NULL, which the column refuses, unless the page is one revision before that. A page
   *   that does not exist counts as revision 0, so the write that creates it goes the same way.
   */
  toGuardedInsert(record: IChangeRecord, mark: string): IStatusStatement {
    return this.toInsert(
      record,
      'CASE WHEN COALESCE((SELECT revision FROM page WHERE id = ?2), 0) = ?10 - 1 THEN 1 END, ?11',
      [record.revision, mark],
    );
  }

  /**
   * Makes the last statement of a content write, which fails the batch unless the page now has the change's revision: else
   * the page is missing, or the work in between touched the revision.
   *
   * @param record - the change, with the revision it makes.
   * @returns an update that writes NULL to `guard` when the revision is another.
   */
  toRevisionCheck(record: IChangeRecord): IStatusStatement {
    return {
      sql: 'UPDATE change SET guard = (SELECT 1 FROM page WHERE id = ?2 AND revision = ?3) WHERE id = ?1',
      values: [record.id, record.pageId, record.revision],
    };
  }

  /**
   * Makes the log row of a change outside the page content.
   *
   * @param record - the change; its revision is `null`.
   * @returns an insert that only a repeated id refuses.
   */
  toUnguardedInsert(record: IChangeRecord): IStatusStatement {
    return this.toInsert(record, '1, NULL', []);
  }

  /**
   * Makes the statement that deletes old lines of a page's log, with those from before its set-up.
   *
   * @remarks
   * Some old lines are still needed, and stay:
   * - a change that is not public yet: the publisher finds in the log which old files it has to draw again;
   * - the newest change of the content: its time is the page's own;
   * - the change that `publish.json` names, which tells this database from an old copy of it;
   * - what was done to an incident, a draft or downtime that is not over: its screen and the clock go by it;
   * - an emergency text that joined an event and is in conflict: only its line says that readers have it.
   *
   * @param pageId - the page.
   * @param untilMs - the time of the youngest line that may go.
   * @param maxCount - the most lines to delete.
   * @returns the statement.
   */
  toDeletion(pageId: string, untilMs: number, maxCount: number): IStatusStatement {
    return {
      sql: `DELETE FROM change WHERE id IN (
  SELECT id FROM change
  WHERE pageId IN (?1, '') AND at <= ?2
    AND COALESCE(json_extract(detailJson, '$.revision'), 0)
      <= COALESCE((SELECT publishedRevision FROM publication WHERE pageId = ?1), 0)
    AND id <> COALESCE((SELECT id FROM change
      WHERE pageId = ?1 AND json_extract(detailJson, '$.revision') IS NOT NULL ORDER BY at DESC LIMIT 1), '')
    AND COALESCE(mark, '-') <> COALESCE((SELECT publishedChangeMark FROM publication WHERE pageId = ?1), '')
    AND NOT EXISTS (SELECT 1 FROM incident WHERE incident.id = change.targetId AND resolvedAt IS NULL)
    AND NOT EXISTS (SELECT 1 FROM emergencyEntry WHERE emergencyEntry.id = change.id)
  LIMIT ?3)`,
      values: [pageId, untilMs, maxCount],
    };
  }

  /**
   * Makes the insert of a change's row.
   *
   * @param record - the change to log.
   * @param guardSql - the expressions for `guard` and `mark`; they may use `?2`, the page's id, and `?10` on.
   * @param guardValues - the values from `?10` on.
   * @returns the statement.
   */
  private toInsert(
    record: IChangeRecord,
    guardSql: string,
    guardValues: IStatusStatement['values'],
  ): IStatusStatement {
    const { revision, writtenTexts, replacedTexts } = record;
    const detail: IChangeDetail = { revision, writtenTexts, replacedTexts };
    return {
      sql: `INSERT INTO change (${rowColumns}, guard, mark) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ${guardSql})`,
      values: [
        ...[record.id, record.pageId, record.atMs, record.actor.kind, record.actor.id],
        ...[record.action, record.target.kind, record.target.id, JSON.stringify(detail)],
        ...guardValues,
      ],
    };
  }

  /** @returns a row as the record it was written from. */
  private readRecord(row: IChangeRow): IChangeRecord {
    const detail = JSON.parse(row.detailJson) as IChangeDetail;
    return {
      id: row.id,
      pageId: row.pageId,
      actor: { kind: row.actorKind, id: row.actorId },
      action: row.action,
      target: { kind: row.targetKind, id: row.targetId },
      atMs: row.at,
      ...detail,
    };
  }
}

/** @returns all that a repeated request must have in common with the first one, but for the target's id, as one text. */
function describeRequest({ pageId, actor, action, target, writtenTexts }: IChange): string {
  const texts = writtenTexts.map(({ name, text }) => [name, text]);
  return JSON.stringify([pageId, actor.kind, actor.id, action, target.kind, texts]);
}
