import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { componentsJsonSql } from '../services/read-incident-list.function.js';

/** An incident as the database has it. */
interface IIncidentRow {
  id: string;
  state: string;
  isAutomatic: 0 | 1;
  startedAt: number;
  resolvedAt: number | null;
  componentsJson: string;
}

/** What a test compares of an incident. */
interface IStoredIncident extends Omit<IIncidentRow, 'isAutomatic' | 'componentsJson'> {
  isMonitors: boolean;
  /** What it says of each component, by the component's place. */
  statuses: Array<[part: number, status: string]>;
}

/**
 * Reads every incident but the two that every test database begins with, the oldest first.
 *
 * @param store - the store.
 * @param partIds - the components, in their places.
 * @returns the incidents.
 */
export async function readStoredIncidents(
  { reader }: IStatusStore,
  partIds: readonly string[],
): Promise<IStoredIncident[]> {
  const rows = await reader.readAll<IIncidentRow>({
    sql: `SELECT id, state, isAutomatic, startedAt, resolvedAt, ${componentsJsonSql} FROM incident
  WHERE kind = 'incident' AND id NOT IN ('outage', 'slowness') ORDER BY rowid`,
    values: [],
  });
  return rows.map(({ isAutomatic, componentsJson, ...row }) => ({
    ...row,
    isMonitors: isAutomatic === 1,
    statuses: (JSON.parse(componentsJson) as IClaimedStatus[])
      .map(({ id, status }): [number, string] => [partIds.indexOf(id), status])
      .sort(),
  }));
}
