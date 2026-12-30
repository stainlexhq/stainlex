import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { ConflictDecision } from '../enums/conflict-decision.enum.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IConflictThing, IEmergencyConflict } from '../interfaces/i-emergency-conflict.js';
import type { IEmergencyEntryRow } from '../interfaces/i-emergency-entry.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';

/** A row of `emergencyEntry` with what it is about. */
interface IConflictRow extends Omit<IEmergencyEntryRow, 'state'> {
  isOnPage: 0 | 1;
  thingId: string | null;
  thingName: string | null;
  thingKind: IConflictThing['kind'];
}

/** Lists the changes made without the admin that wait for a person, and ends the wait (F50, design part 1 §5.4). */
export class EmergencyConflictService {
  /** @param store - holds them. */
  constructor(private readonly store: IStatusStore) {}

  /**
   * Lists what waits.
   *
   * @returns the conflicts, the one first seen first.
   */
  async list(): Promise<IEmergencyConflict[]> {
    const rows = await this.store.reader.readAll<IConflictRow>({
      sql: `SELECT entry.id, entry.reason, entry.documentJson, entry.seenAt,
    EXISTS (SELECT 1 FROM incidentUpdate WHERE incidentUpdate.id = entry.id) AS isOnPage,
    COALESCE(incident.id, component.id) AS thingId, COALESCE(incident.name, component.name) AS thingName,
    COALESCE(incident.kind, 'component') AS thingKind
  FROM emergencyEntry AS entry
  LEFT JOIN incident ON incident.id = json_extract(entry.documentJson, '$.incidentId')
    AND incident.publishedAt IS NOT NULL
  LEFT JOIN component ON component.id = json_extract(entry.documentJson, '$.fields.componentId')
  WHERE entry.state = 'conflict' ORDER BY entry.seenAt, entry.id`,
      values: [],
    });
    return rows.map(toConflict);
  }

  /**
   * Notes what a person has decided about one. The next pass deletes its file, and what readers see stays as it is.
   *
   * @param change - who decides, with the change's own id.
   * @param fileId - the file.
   * @param decision - what they say.
   * @returns the change as logged. One that somebody else has decided about stays decided.
   */
  decide(
    change: IContentRequest['change'],
    fileId: string,
    decision: ConflictDecision,
  ): Promise<IChangeRecord> {
    const target = { kind: ChangeTargetKind.emergencyFile, id: fileId };
    return this.store.outsideWrites.writeLogged(
      { ...change, action: decision, target, writtenTexts: [] },
      [
        {
          sql: "UPDATE emergencyEntry SET state = 'decided' WHERE id = ?1 AND state = 'conflict'",
          values: [fileId],
        },
      ],
    );
  }
}

/** Turns a row into a conflict. */
function toConflict(row: IConflictRow): IEmergencyConflict {
  const document = JSON.parse(row.documentJson) as EmergencyFile | string;
  const isText = typeof document === 'string';
  const { thingId: id, thingKind: kind, thingName: name } = row;
  return {
    ...{ id: row.id, reason: row.reason ?? '', seenAtMs: row.seenAt, isOnPage: row.isOnPage === 1 },
    ...{ file: isText ? null : document, text: isText ? document : '' },
    thing: id === null || name === null ? null : { id, name, kind },
  };
}
