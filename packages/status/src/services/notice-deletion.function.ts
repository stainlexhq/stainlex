import type { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/**
 * Makes the statement that deletes every notice about some things, and with them their deliveries (F50, appendix §A).
 *
 * @remarks
 * The subject of a notice has no key in the database. So this goes into the batch that deletes the subject.
 *
 * @param subjectKind - what kind of things they are.
 * @param subjects - what stands in the brackets of an `IN`: a query that gives their ids, or the ids themselves.
 * @returns the statement.
 */
export function toNoticeDeletion(
  subjectKind: NoticeSubjectKind,
  { sql, values }: IStatusStatement,
): IStatusStatement {
  return {
    sql: `DELETE FROM notice WHERE subjectKind = '${subjectKind}' AND subjectId IN (${sql})`,
    values,
  };
}
