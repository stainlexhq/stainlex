/**
 * SQL for the id of the update of `incident` that whoever follows a component that joins is told of: the newest public one that
 * people were told of, or are to be. `NULL` when there is none.
 */
export const newestToldUpdateSql = `(SELECT id FROM incidentUpdate WHERE incidentId = incident.id
    AND isPublic = 1 AND (isTellingWanted = 1 OR EXISTS (SELECT 1 FROM notice WHERE notice.id = incidentUpdate.id))
    ORDER BY displayAt DESC, incidentUpdate.rowid DESC LIMIT 1)`;
