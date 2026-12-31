import type { IStatusReader } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';

/**
 * Says whether an import has begun to write the page and its open incidents are not here yet (F50, design part 3 §13). Published now,
 * the page would be green during an outage.
 *
 * @remarks
 * It counts for a while after the last sign of the import only. A server that starts again goes on with it; should that fail too, a
 * page that never changes again would be worse than one that lacks an old incident.
 *
 * @param reader - reads what the import notes, which may be another process.
 * @param nowMs - now.
 * @returns whether to wait with publishing.
 */
export async function isPublishingHeld(reader: IStatusReader, nowMs: number): Promise<boolean> {
  const rows = await reader.readAll({
    sql: 'SELECT 1 FROM importItem WHERE kind = ?1 AND state = ?2 AND readAt > ?3 LIMIT 1',
    values: [
      ...[ImportItemKind.writing, ImportItemState.waiting],
      nowMs - importRules.publishingHeldMs,
    ],
  });
  return rows.length > 0;
}
