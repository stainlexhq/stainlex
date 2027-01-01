import { keptCountsSql } from '../constants/kept-counts.constant.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/**
 * Makes the statement that lets the latest earlier notice go out after all, once that of a newer update is taken back (F50, design
 * part 2 §10.2).
 *
 * @remarks
 * It is only about one that a newer update had taken the place of, never one that had gone out or had nobody to tell. Should
 * another newer one have gone out as well, the release finds that again.
 *
 * @param updateId - the newer update. While it still has its notice, the statement does nothing.
 * @returns the statement, for the batch that deletes the notice, after that.
 */
export function toNoticeReopening(updateId: string): IStatusStatement {
  return {
    sql: `UPDATE notice SET fannedOutAt = NULL, finishedAt = NULL, ${keptCountsSql},
    detailJson = json_remove(detailJson, '$.isOvertaken')
  WHERE NOT EXISTS (SELECT 1 FROM notice WHERE id = ?1) AND id = (
    SELECT earlier.id FROM incidentUpdate AS taken
      JOIN incidentUpdate AS earlierUpdate ON earlierUpdate.incidentId = taken.incidentId
      JOIN notice AS earlier ON earlier.id = earlierUpdate.id
    WHERE taken.id = ?1 AND (earlierUpdate.displayAt, earlierUpdate.rowid) < (taken.displayAt, taken.rowid)
      AND json_extract(earlier.detailJson, '$.isOvertaken') = 1
    ORDER BY earlierUpdate.displayAt DESC, earlierUpdate.rowid DESC LIMIT 1)`,
    values: [updateId],
  };
}
