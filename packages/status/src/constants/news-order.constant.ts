/**
 * SQL for the place of a notice among the news of its incident, to compare or to order by: that of its update on the page, by
 * time, and of two of one moment, by which was written first. A reminder has no update and goes by when it was written.
 *
 * @remarks
 * Not the order of the notices: an update can be dated back, or its telling switched on late. The statement has the update as
 * `ownUpdate`, joined with `LEFT JOIN incidentUpdate AS ownUpdate ON ownUpdate.id = notice.occasion`.
 */
export const newsOrderSql = [
  'COALESCE(ownUpdate.displayAt, notice.createdAt)',
  'COALESCE(ownUpdate.rowid, 0)',
] as const;
