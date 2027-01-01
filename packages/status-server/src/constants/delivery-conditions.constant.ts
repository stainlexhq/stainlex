import {
  DeliveryState,
  isFromBeforeEndSql,
  newsOrderSql,
  NoticeKind,
  NoticeSubjectKind,
  SubscriberState,
  toReminderPastSql,
} from '@stainlex/status';

import { deliveryRules } from './delivery-rules.constant.js';

/**
 * The conditions by which the queue of emails is read and changed, as SQL (F50, design part 2 §10.2). In all of them `?1` is now,
 * `?2` the end from which a claim, and `?3` the time from which a delivery that is put off, was written by a wrong clock:
 * {@link toConditionTimes}.
 */

const { waiting, sending } = DeliveryState;

/** The kinds that `DeliveryMailService` has a text for. Any other waits, unsent, for the release that has one. */
export const sentKindsSql = `('${NoticeKind.confirm}', '${NoticeKind.manage}', '${NoticeKind.update}', '${NoticeKind.reminder}')`;

/** The kinds of which a newer update takes the place. */
export const newsKindsSql = `('${NoticeKind.update}', '${NoticeKind.reminder}')`;

/** @returns the values of `?1`, `?2` and `?3`. */
export function toConditionTimes(nowMs: number): [number, number, number] {
  return [nowMs, nowMs + deliveryRules.longestBelievedMs, nowMs + deliveryRules.longestDelayMs];
}

/** Whether no living sender has a row of `delivery` that is not over. The first condition is that of the index `deliveryDue`. */
export const isFreeSql = `delivery.state IN ('waiting','sending')
    AND (delivery.state = '${waiting}' OR COALESCE(leaseUntil, 0) <= ?1 OR leaseUntil > ?2)`;

/**
 * Whether the page of a row of `notice` may send at all: not while a restored one waits for its owner, nor while the public page
 * is known to hold changes that are not in this database: another server may have told people then. Nor before those who left
 * after the backup are taken out.
 */
export const isPageSendingSql = `NOT EXISTS (SELECT 1 FROM publication WHERE publication.pageId = notice.pageId
    AND (restoredAt IS NOT NULL OR behindSince IS NOT NULL OR leavesMissingSince IS NOT NULL))`;

const ownOrderSql = newsOrderSql.map((place) => place.replaceAll('notice.', 'own.')).join(', ');

/**
 * The notices of newer updates of the same incident that the person of a row of `delivery` gets too, as `newer`: what follows
 * `SELECT`. It goes by the person and not by the incident, since the newer one may be for others only.
 */
export const newerNoticesSql = `FROM notice AS own JOIN notice AS newer ON newer.subjectKind = own.subjectKind
      AND newer.subjectId = own.subjectId AND newer.kind = '${NoticeKind.update}'
    JOIN incidentUpdate AS newerUpdate ON newerUpdate.id = newer.occasion
    JOIN delivery AS next ON next.noticeId = newer.id AND next.subscriberId = delivery.subscriberId
    LEFT JOIN incidentUpdate AS ownUpdate ON ownUpdate.id = own.occasion
  WHERE own.id = delivery.noticeId AND own.subjectKind = '${NoticeSubjectKind.incident}' AND own.kind IN ${newsKindsSql}
    AND (newerUpdate.displayAt, newerUpdate.rowid) > (${ownOrderSql})`;

/** Whether another message about the same incident is on its way to the person: the two could arrive in the wrong order. */
export const isOtherOnItsWaySql = `EXISTS (SELECT 1 FROM delivery AS other JOIN notice AS otherNotice ON otherNotice.id = other.noticeId
    WHERE other.subscriberId = delivery.subscriberId AND other.noticeId <> delivery.noticeId AND other.state = '${sending}'
      AND other.leaseUntil > ?1 AND other.leaseUntil <= ?2 AND notice.subjectKind = '${NoticeSubjectKind.incident}'
      AND otherNotice.subjectKind = notice.subjectKind AND otherNotice.subjectId = notice.subjectId)`;

/** Whether the person has the whole page, or one of the components that the notice is about. */
const isChosenSql = `(subscriber.isWholePage = 1 OR EXISTS (SELECT 1 FROM subscriberComponent
    WHERE subscriberId = subscriber.id AND componentId IN (
      SELECT value FROM json_each(notice.detailJson, '$.componentIds')
      UNION ALL SELECT value FROM json_each(notice.detailJson, '$.toldComponentIds'))))`;

/**
 * Whether the person still gets this. Whoever has left, or has dropped the component, hears of no incident, but does get what
 * somebody with their address asks for, such as the mail to confirm.
 */
const isForPersonSql = `CASE notice.kind
    WHEN '${NoticeKind.confirm}' THEN subscriber.state <> '${SubscriberState.active}'
    ELSE subscriber.state = '${SubscriberState.active}' END
  AND (notice.subjectKind = '${NoticeSubjectKind.subscriber}' OR (
    NOT EXISTS (SELECT 1 FROM suppression WHERE addressHash = subscriber.addressHash) AND ${isChosenSql}))`;

/** Whether a row of `notice` is about an update from before the end of an incident that is over. */
export const isOldNewsSql = `(notice.kind = '${NoticeKind.update}' AND ${isFromBeforeEndSql})`;

/** Whether a message is no news any more, or not for this person any more. */
export const isOutdatedSql = `(${isOldNewsSql} OR (notice.kind = '${NoticeKind.reminder}' AND ${toReminderPastSql('?1')}) OR NOT (${isForPersonSql}))`;
