import { finalDowntimeStates } from '../constants/downtime-moves.constant.js';
import { countedDeliveriesSql } from '../constants/counted-deliveries.constant.js';
import { newsOrderSql } from '../constants/news-order.constant.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';
import type { INotice } from '../interfaces/i-notice.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';

const finalStatesSql = [IncidentState.resolved, ...finalDowntimeStates]
  .map((state) => `'${state}'`)
  .join(', ');

/** @returns SQL for whether a subscriber chose one of the components in a list of the notice. */
function toChoiceSql(list: 'componentIds' | 'toldComponentIds'): string {
  return `EXISTS (SELECT 1 FROM subscriberComponent WHERE subscriberId = subscriber.id AND componentId IN (
      SELECT value FROM json_each((SELECT detailJson FROM notice WHERE id = ?1), '$.${list}')))`;
}

/** SQL for whether the notice goes out once more, for components that joined since. */
const isSpreadSql =
  "(SELECT json_extract(detailJson, '$.toldComponentIds') FROM notice WHERE id = ?1) IS NOT NULL";

/**
 * Whom a notice is for, by what it is about, as a condition on a row of `subscriber`. The components of an incident are those
 * it had with this update: whoever chose one that joined later hears of the later update alone. When it goes out once more for
 * new components, whoever it was for before gets nothing.
 */
const audienceSql: Readonly<Record<NoticeSubjectKind, string>> = {
  [NoticeSubjectKind.incident]: `(subscriber.isWholePage = 1 OR ${toChoiceSql('componentIds')})
    AND NOT (${isSpreadSql} AND (subscriber.isWholePage = 1 OR ${toChoiceSql('toldComponentIds')}))`,
  // A status without an incident is told to nobody by email (design part 2 §10.3).
  [NoticeSubjectKind.component]: '0',
  [NoticeSubjectKind.subscriber]: 'subscriber.id = notice.subjectId',
  // Nobody is mailed about another page's state in Core (hub design H9).
  [NoticeSubjectKind.linkedPage]: '0',
};

/**
 * SQL for whether what a notice says is no news any more: a newer update of the same incident has gone to people, and holds the
 * earlier ones; or the incident is over, and the notice is about an update from before its end.
 */
const isOvertakenSql = `(notice.subjectKind = 'incident' AND notice.kind IN ('update', 'reminder') AND (
    EXISTS (SELECT 1 FROM notice AS newer JOIN incidentUpdate AS newerUpdate ON newerUpdate.id = newer.occasion
      LEFT JOIN incidentUpdate AS ownUpdate ON ownUpdate.id = notice.occasion
      WHERE newer.subjectKind = 'incident' AND newer.subjectId = notice.subjectId AND newer.kind = 'update'
        AND (newerUpdate.displayAt, newerUpdate.rowid) > (${newsOrderSql.join(', ')})
        AND (newer.fannedOutAt IS NOT NULL OR json_extract(newer.detailJson, '$.toldComponentIds') IS NOT NULL))
    OR EXISTS (SELECT 1 FROM incidentUpdate JOIN incident ON incident.id = incidentUpdate.incidentId
      WHERE incidentUpdate.id = notice.occasion AND incident.state IN (${finalStatesSql})
        AND incidentUpdate.state NOT IN (${finalStatesSql}))))`;

/** SQL for whether somebody is still to get the notice. */
const isOpenSql =
  "EXISTS (SELECT 1 FROM delivery WHERE noticeId = ?1 AND state IN ('waiting', 'sending'))";

/**
 * Says who is told what (F50, design part 2 §10.3): only people who have confirmed, whose address takes mail, and who have not
 * left. The one message to somebody who has not confirmed asks them to.
 */
export class NoticeAudienceService {
  /**
   * Makes the statements that give each person a notice is for one delivery.
   *
   * @remarks
   * One statement makes all of them, and the next one notes it in the same batch. So a crash leaves all or none, and whoever
   * comes second, after a crash or on another server, finds it noted and makes none. The key of `delivery` would refuse a
   * second one for the same person too.
   *
   * @param notice - the notice.
   * @param atMs - the time now, from which the deliveries are due.
   * @returns the statements, for one batch of their own.
   */
  toFanOut(
    { id, subjectKind }: Pick<INotice, 'id' | 'subjectKind'>,
    atMs: number,
  ): IStatusStatement[] {
    return [
      {
        sql: `INSERT INTO delivery (noticeId, subscriberId, state, dueAt)
  SELECT notice.id, subscriber.id, 'waiting', ?2 FROM notice JOIN subscriber ON subscriber.pageId = notice.pageId
  WHERE notice.id = ?1 AND notice.fannedOutAt IS NULL AND NOT ${isOvertakenSql}
    AND subscriber.channel = 'email'
    AND subscriber.state = CASE notice.kind WHEN 'confirm' THEN 'unconfirmed' ELSE 'active' END
    AND NOT EXISTS (SELECT 1 FROM suppression WHERE addressHash = subscriber.addressHash)
    AND ${audienceSql[subjectKind]}
  ON CONFLICT DO NOTHING`,
        values: [id, atMs],
      },
      {
        // With nobody to tell, it is over at once. One whose place a newer one took can still get it back.
        sql: `UPDATE notice SET fannedOutAt = ?2,
    finishedAt = CASE WHEN ${isOpenSql} THEN NULL ELSE ?2 END,
    countsJson = CASE WHEN ${isOpenSql} THEN countsJson ELSE COALESCE(countsJson, ${countedDeliveriesSql}) END,
    detailJson = CASE WHEN ${isOvertakenSql} THEN json_set(detailJson, '$.isOvertaken', json('true')) ELSE detailJson END
  WHERE id = ?1 AND fannedOutAt IS NULL`,
        values: [id, atMs],
      },
    ];
  }
}
