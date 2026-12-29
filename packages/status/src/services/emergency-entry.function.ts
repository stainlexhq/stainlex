import { EmergencyEntryState } from '../enums/emergency-entry-state.enum.js';
import type { IEmergencyEntryRow, IEventEntryRow } from '../interfaces/i-emergency-entry.js';
import type { IEmergencyEvent } from '../interfaces/i-emergency-event.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { describeMisfit } from './emergency-refusal.function.js';

/** What became of a file, and why. */
type EntryStanding = Pick<IEmergencyEntryRow, 'state' | 'reason'>;

/** The files about one incident or downtime that the database has seen before. */
interface IEventEntries {
  /** The rows by their ids. */
  rows: ReadonlyMap<string, IEventEntryRow>;
  /** The files. */
  files: readonly EmergencyFile[];
  /** The ids of those that are in it. */
  heldIds: ReadonlySet<string>;
}

/**
 * Reads the files about an incident or a downtime that were written into it, also those a late one has pushed out again. One
 * that never got into it is tried by itself, so it is not among them.
 *
 * @param reader - the content write's reader.
 * @param incidentId - the incident or the downtime.
 * @returns the files.
 */
export async function readEventEntries(
  reader: IStatusReader,
  incidentId: string,
): Promise<IEventEntries> {
  const rows = await reader.readAll<IEventEntryRow>({
    sql: `SELECT id, state, reason, documentJson,
    EXISTS (SELECT 1 FROM incidentUpdate WHERE incidentUpdate.id = emergencyEntry.id) AS isInTimeline
  FROM emergencyEntry WHERE json_extract(documentJson, '$.incidentId') = ?1
    AND (state <> 'conflict' OR EXISTS (SELECT 1 FROM change WHERE change.id = emergencyEntry.id))`,
    values: [incidentId],
  });
  const held = rows.filter(
    ({ isInTimeline, state }) => isInTimeline === 1 || state !== EmergencyEntryState.conflict,
  );
  return {
    rows: new Map(rows.map((row) => [row.id, row])),
    files: rows.map(({ documentJson }) => JSON.parse(documentJson) as EmergencyFile),
    heldIds: new Set(held.map(({ id }) => id)),
  };
}

/**
 * Tells whether a file that counts later has set the same component in the same millisecond: of two such, the ids decide.
 *
 * @param reader - the content write's reader.
 * @param componentId - the component.
 * @param file - the file that sets it now.
 * @returns whether it changes nothing.
 */
export async function isOverruled(
  reader: IStatusReader,
  componentId: string,
  { at, id }: Pick<EmergencyFile, 'at' | 'id'>,
): Promise<boolean> {
  const later = await reader.readAll<object>({
    sql: `SELECT id FROM emergencyEntry WHERE state <> 'conflict' AND id > ?1
    AND json_extract(documentJson, '$.at') = ?2 AND json_extract(documentJson, '$.fields.componentId') = ?3`,
    values: [id, at, componentId],
  });
  return later.length > 0;
}

/**
 * Makes the statements that remember what became of a file, and of those it sent through the rules again.
 *
 * @param file - the file.
 * @param outcome - what the rules made of them.
 * @param entries - what was known of the others. What a person has decided stays.
 * @returns the statements.
 */
export function listEntryStatements(
  file: EmergencyFile,
  { judgedIds, refusals }: Pick<IEmergencyEvent, 'judgedIds' | 'refusals'>,
  { rows }: Pick<IEventEntries, 'rows'>,
): IStatusStatement[] {
  const describe = (id: string): EntryStanding => {
    const refusal = refusals.get(id);
    return refusal === undefined
      ? { state: EmergencyEntryState.takenIn, reason: null }
      : { state: EmergencyEntryState.conflict, reason: describeMisfit(refusal) };
  };
  const others = [...judgedIds].flatMap((id) => {
    const row = rows.get(id);
    const { reason, state } = describe(id);
    const isAsBefore = row === undefined || (row.state === state && row.reason === reason);
    return isAsBefore ? [] : [{ id, reason, state }];
  });
  return [
    toEntryInsert(file, describe(file.id)),
    ...others.map(({ id, reason, state }) => ({
      sql: "UPDATE emergencyEntry SET state = ?2, reason = ?3 WHERE id = ?1 AND state <> 'decided'",
      values: [id, state, reason],
    })),
  ];
}

/**
 * Makes the statement that remembers a file, in the batch of its change. One that has waited until now has a row already.
 *
 * @param file - the file.
 * @param standing - what became of it.
 * @returns the statement. The time comes from the change's own row.
 */
export function toEntryInsert(
  file: EmergencyFile,
  { reason, state }: EntryStanding,
): IStatusStatement {
  return {
    sql: `INSERT INTO emergencyEntry (id, state, reason, documentJson, seenAt)
  VALUES (?1, ?2, ?3, ?4, (SELECT at FROM change WHERE id = ?1))
  ON CONFLICT (id) DO UPDATE SET state = excluded.state, reason = excluded.reason, documentJson = excluded.documentJson`,
    values: [file.id, state, reason, JSON.stringify(file)],
  };
}
