/**
 * Whether the page was restored and no owner has confirmed it yet, as a condition of SQL (F50, design part 3 §16.2). Until
 * then the people and the keys are those of the backup, so somebody who was removed since is back.
 */
export const isPageRestoredSql = 'EXISTS (SELECT 1 FROM publication WHERE restoredAt IS NOT NULL)';
