import { DeliveryState } from '@stainlex/status';

/**
 * SQL for whether every delivery of a row of `notice` is over, and nobody has noted it (F50, appendix §A). That is so once the
 * last one was sent, and when the people who still waited have left.
 */
export const isNoticeOverSql = `finishedAt IS NULL AND fannedOutAt IS NOT NULL AND NOT EXISTS (SELECT 1 FROM delivery
    WHERE noticeId = notice.id AND state IN ('${DeliveryState.waiting}', '${DeliveryState.sending}'))`;
