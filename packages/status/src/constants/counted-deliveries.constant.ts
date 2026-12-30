/**
 * SQL for how many deliveries of the notice of the outer statement ended in which state, as `countsJson` holds it (F50, appendix
 * §A). A notice without any gives `{}`.
 */
export const countedDeliveriesSql = `(SELECT json_group_object(state, rowCount) FROM (
    SELECT state, COUNT(*) AS rowCount FROM delivery WHERE noticeId = notice.id GROUP BY state ORDER BY state))`;
