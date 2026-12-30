/**
 * SQL that sets the counts of a notice that goes out once more: they are counted anew at its end, from its deliveries. When those
 * are deleted already, what was counted stays.
 */
export const keptCountsSql = `countsJson = CASE WHEN EXISTS (SELECT 1 FROM delivery WHERE noticeId = notice.id) THEN NULL
      ELSE NULLIF(notice.countsJson, '{}') END`;
