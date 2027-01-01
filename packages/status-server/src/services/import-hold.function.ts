import { ChangeActorKind, ChangeTargetKind, type IStatusReader, LeaseName } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import { readImportSource } from './import-source.function.js';

/** Which service the note of an import names. */
interface ISourceRow {
  /** `null` for Statuspage. */
  source: ImportSource | null;
}

/** SQL for whether another import has brought its incidents since the last sign of a note: then what that one lacks counts no more. */
const isOutdoneSql = `EXISTS (SELECT 1 FROM importItem AS later WHERE later.importId <> note.importId AND later.readAt >= note.readAt
    AND (later.kind = '${ImportItemKind.result}'
      OR later.kind = '${ImportItemKind.writing}' AND later.state = '${ImportItemState.read}'))`;

/** SQL for the note of an import whose incidents are not on the page yet, unless a later import has brought its own. */
const unfinishedSql = `note.kind = '${ImportItemKind.writing}' AND note.state = '${ImportItemState.waiting}' AND NOT ${isOutdoneSql}`;

/** SQL for whether an import is at work at the moment `?1`. */
const isAtWorkSql = `EXISTS (SELECT 1 FROM lease WHERE id = '${LeaseName.import}' AND expiresAt > ?1)`;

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
 *   that lacks an old incident. While an import is at work it may take longer than when nobody goes on.
 * - **An incident that the team publishes ends it at once,** since nothing is more urgent.
 *
 * @param reader - reads what the import notes, which may be another process.
 * @param nowMs - now.
 * @returns whether to wait with publishing.
 */
export async function isPublishingHeld(reader: IStatusReader, nowMs: number): Promise<boolean> {
  const rows = await reader.readAll({
    sql: `SELECT 1 FROM importItem AS note WHERE ${unfinishedSql}
  AND COALESCE(note.documentJson ->> 'stoppedAtMs', note.documentJson ->> 'signAtMs') > CASE WHEN ${isAtWorkSql} THEN ?2 ELSE ?3 END
  AND NOT ${isNewsOutSql} LIMIT 1`,
    values: [
      ...[nowMs, nowMs - importRules.publishingHeldAtWorkMs],
      nowMs - importRules.publishingHeldMs,
    ],
  });
  return rows.length > 0;
}

/**
 * Says whether a stopped import has left the page without its incidents, and nothing is at work to bring them.
 *
 * @param reader - as in {@link isPublishingHeld}.
 * @param nowMs - now.
 * @returns the service it is from, so that somebody can be told; `null` when the page lacks nothing.
 */
export async function findLackingImport(
  reader: IStatusReader,
  nowMs: number,
): Promise<ImportSource | null> {
  const [row] = await reader.readAll<ISourceRow>({
    sql: `SELECT note.documentJson ->> '$.report.source' AS source FROM importItem AS note WHERE ${unfinishedSql}
  AND NOT ${isAtWorkSql} LIMIT 1`,
    values: [nowMs],
  });
  return row === undefined ? null : readImportSource({ source: row.source ?? undefined });
}
