import { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { toNoticeDeletion } from './notice-deletion.function.js';

/**
 * Makes the statements that delete subscribers with all that is about them: the components they chose, every delivery to
 * them and every notice about their subscription (F50, design part 2 §10.1).
 *
 * @param subscribers - a query that gives the id of each, as its only column.
 * @returns the statements, for one batch, in this order. The last one's count is the number of subscribers.
 */
export function toSubscriberDeletion(subscribers: IStatusStatement): IStatusStatement[] {
  return [
    toNoticeDeletion(NoticeSubjectKind.subscriber, subscribers),
    { sql: `DELETE FROM subscriber WHERE id IN (${subscribers.sql})`, values: subscribers.values },
  ];
}
