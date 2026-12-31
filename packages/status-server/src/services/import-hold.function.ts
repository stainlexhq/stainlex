import { ChangeActorKind, ChangeTargetKind, type IStatusReader, LeaseName } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';

/** SQL for the note of an import whose incidents are not on the page yet. */
const unfinishedSql = `note.kind = '${ImportItemKind.writing}' AND note.state = '${ImportItemState.waiting}'`;

/** SQL for whether somebody has told readers of an incident since the import began: a person, a script, a check or a command. */
const isNewsOutSql = `EXISTS (SELECT 1 FROM change JOIN incidentUpdate ON incidentUpdate.incidentId = change.targetId
    WHERE change.at >= note.documentJson ->> 'beganAtMs' AND change.targetKind = '${ChangeTargetKind.incident}'
      AND change.actorKind NOT IN ('${ChangeActorKind.import}', '${ChangeActorKind.clock}')
      AND incidentUpdate.isPublic = 1 AND incidentUpdate.createdAt >= note.documentJson ->> 'beganAtMs')`;

/**
 * Says whether an import has begun to write the page and its open incidents are not here yet (F50, design part 3 §13). Published now,
 * the page would be green during an outage.
 *
 * @remarks
 * - **It counts from the first stop,** and no later try begins the time anew: a page that never changes again would be worse than one
 *   that lacks an old incident.
 * - **An incident that the team publishes ends it at once,** since nothing is more urgent.
 *
 * @param reader - reads what the import notes, which may be another process.
 * @param nowMs - now.
 * @returns whether to wait with publishing.
 */
export async function isPublishingHeld(reader: IStatusReader, nowMs: number): Promise<boolean> {
  const rows = await reader.readAll({
    sql: `SELECT 1 FROM importItem AS note WHERE ${unfinishedSql}
  AND COALESCE(note.documentJson ->> 'stoppedAtMs', note.documentJson ->> 'signAtMs') > ?1 AND NOT ${isNewsOutSql} LIMIT 1`,
    values: [nowMs - importRules.publishingHeldMs],
  });
  return rows.length > 0;
}

/**
 * Says whether a stopped import has left the page without its incidents, and nothing is at work to bring them.
 *
 * @param reader - as in {@link isPublishingHeld}.
 * @param nowMs - now.
 * @returns whether somebody should be told.
 */
export async function isLackingIncidents(reader: IStatusReader, nowMs: number): Promise<boolean> {
  const rows = await reader.readAll({
    sql: `SELECT 1 FROM importItem AS note WHERE ${unfinishedSql}
  AND NOT EXISTS (SELECT 1 FROM lease WHERE id = '${LeaseName.import}' AND expiresAt > ?1) LIMIT 1`,
    values: [nowMs],
  });
  return rows.length > 0;
}
