import { countedDeliveriesSql } from '../constants/counted-deliveries.constant.js';
import { isFromBeforeEndSql } from '../constants/ended-incident.constant.js';
import { newestToldUpdateSql } from '../constants/newest-told-update.constant.js';
import { newsOrderSql } from '../constants/news-order.constant.js';
import { toReminderPastSql } from '../constants/reminder-past.constant.js';
import { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';
import type { INotice } from '../interfaces/i-notice.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/** SQL for whether anything can go to a subscriber at all. */
const isReachableSql = `subscriber.channel = 'email'
    AND NOT EXISTS (SELECT 1 FROM suppression WHERE addressHash = subscriber.addressHash)`;

/** @returns SQL for whether a subscriber hears of what concerns some components, given as the arguments of `json_each`. */
function toConcernedSql(componentIds: string): string {
  return `(subscriber.isWholePage = 1 OR EXISTS (SELECT 1 FROM subscriberComponent WHERE subscriberId = subscriber.id
      AND componentId IN (SELECT value FROM json_each(${componentIds}))))`;
}

/** @returns the arguments of `json_each` for a list of components of the notice. */
function toListOfNotice(list: 'componentIds' | 'toldComponentIds'): string {
  return `(SELECT detailJson FROM notice WHERE id = ?1), '$.${list}'`;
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
  [NoticeSubjectKind.incident]: `${toConcernedSql(toListOfNotice('componentIds'))}
    AND NOT (${isSpreadSql} AND ${toConcernedSql(toListOfNotice('toldComponentIds'))})`,
  // A status without an incident is told to nobody by email (design part 2 §10.3).
  [NoticeSubjectKind.component]: '0',
  [NoticeSubjectKind.subscriber]: 'subscriber.id = notice.subjectId',
  // Nobody is mailed about another page's state in Core (hub design H9).
  [NoticeSubjectKind.linkedPage]: '0',
};

/**
 * SQL for whether what a notice says is no news any more: a newer update of the same incident has gone to people, and holds the
 * earlier ones; or the incident is over, and the notice is about an update from before its end; or it is a reminder that comes too
 * late. `?2` is now.
 */
const isOvertakenSql = `((notice.subjectKind = 'incident' AND notice.kind IN ('update', 'reminder') AND (
    EXISTS (SELECT 1 FROM notice AS newer JOIN incidentUpdate AS newerUpdate ON newerUpdate.id = newer.occasion
      LEFT JOIN incidentUpdate AS ownUpdate ON ownUpdate.id = notice.occasion
      WHERE newer.subjectKind = 'incident' AND newer.subjectId = notice.subjectId AND newer.kind = 'update'
        AND (newerUpdate.displayAt, newerUpdate.rowid) > (${newsOrderSql.join(', ')})
        AND (newer.fannedOutAt IS NOT NULL OR json_extract(newer.detailJson, '$.toldComponentIds') IS NOT NULL))
    OR ${isFromBeforeEndSql}))
  OR (notice.kind = 'reminder' AND ${toReminderPastSql('?2')}))`;

/** SQL for whether somebody is still to get the notice. */
const isOpenSql =
  "EXISTS (SELECT 1 FROM delivery WHERE noticeId = ?1 AND state IN ('waiting', 'sending'))";

/**
 * Says who is told what (F50, design part 2 §10.3): only people who have confirmed, whose address takes mail, and who have not
 * left. The one message to somebody who has not confirmed asks them to.
 */
export class NoticeAudienceService {
  /**
   * Makes the statement that counts whom an update about some components would be told to now: by the very conditions of
   * {@link toFanOut}.
   *
   * @param pageId - the page.
   * @param componentIds - the components.
   * @param toldComponentIds - of which people were told already: whoever that concerns is left out; `null` leaves nobody out.
   * @returns the statement, whose one row has `count`.
   */
  toCount(
    pageId: string,
    componentIds: readonly string[],
    toldComponentIds: readonly string[] | null = null,
  ): IStatusStatement {
    return {
      sql: `SELECT COUNT(*) AS count FROM subscriber
  WHERE pageId = ?1 AND ${isReachableSql} AND state = 'active' AND ${toConcernedSql('?2')}
    AND NOT (?3 IS NOT NULL AND ${toConcernedSql('?3')})`,
      values: [
        pageId,
        JSON.stringify(componentIds),
        toldComponentIds === null ? null : JSON.stringify(toldComponentIds),
      ],
    };
  }

  /**
   * Makes the statement that finds what a component that joins a downtime does: by the conditions of
   * `NoticeService.planSpreadNotice`, so that the form can say it before.
   *
   * @param incidentId - the downtime.
   * @returns the statement. Its one row has `isWaiting`, whether the notice has gone to nobody yet, so that it also goes to those
   *   it is for now; `componentIdsJson`, the components of that notice; and `toldComponentIdsJson`, those of which people were
   *   told, or `null`. There is no row when nobody was to hear of the downtime: then nobody hears of the component.
   */
  toSpread(incidentId: string): IStatusStatement {
    return {
      sql: `SELECT notice.id IS NOT NULL AND notice.fannedOutAt IS NULL AS isWaiting,
    COALESCE(notice.detailJson -> '$.componentIds', '[]') AS componentIdsJson,
    CASE WHEN notice.id IS NOT NULL AND notice.fannedOutAt IS NULL THEN notice.detailJson -> '$.toldComponentIds'
      ELSE (SELECT json_group_array(id) FROM (
        SELECT componentId AS id FROM incidentComponent WHERE incidentId = incident.id
        UNION SELECT value FROM json_each(notice.detailJson, '$.componentIds')
        UNION SELECT value FROM json_each(notice.detailJson, '$.toldComponentIds'))) END AS toldComponentIdsJson
  FROM incident JOIN incidentUpdate AS newest ON newest.id = ${newestToldUpdateSql}
    LEFT JOIN notice ON notice.id = newest.id
  WHERE incident.id = ?1`,
      values: [incidentId],
    };
  }

  /**
   * Makes the statement that counts whom a notice about an update goes to: by the very conditions of {@link toFanOut}, so that one
   * that goes out once more counts only those whom it was not for before.
   *
   * @param noticeId - the notice.
   * @returns the statement, whose one row has `count`.
   */
  toNoticeCount(noticeId: string): IStatusStatement {
    return {
      sql: `SELECT COUNT(*) AS count FROM subscriber
  WHERE pageId = (SELECT pageId FROM notice WHERE id = ?1) AND ${isReachableSql} AND state = 'active'
    AND ${audienceSql[NoticeSubjectKind.incident]}`,
      values: [noticeId],
    };
  }

  /**
   * Makes the statement that counts the people who can be told and chose components, by what they chose.
   *
   * @param pageId - the page.
   * @param maxCount - the most rows to give.
   * @returns the statement: a row for each choice, with `componentIds`, a space between them, and `count`.
   */
  toGroups(pageId: string, maxCount: number): IStatusStatement {
    return {
      sql: `SELECT componentIds, COUNT(*) AS count FROM (
    SELECT (SELECT group_concat(componentId, ' ') FROM (SELECT componentId FROM subscriberComponent
        WHERE subscriberId = subscriber.id ORDER BY componentId)) AS componentIds
      FROM subscriber WHERE pageId = ?1 AND ${isReachableSql} AND state = 'active' AND isWholePage = 0)
  WHERE componentIds IS NOT NULL GROUP BY componentIds ORDER BY componentIds LIMIT ?2`,
      values: [pageId, maxCount],
    };
  }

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
    AND ${isReachableSql}
    AND subscriber.state = CASE notice.kind WHEN 'confirm' THEN 'unconfirmed' ELSE 'active' END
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
