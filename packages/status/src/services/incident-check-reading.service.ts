import { SignalState } from '../enums/signal-state.enum.js';
import type { IIncidentChecks } from '../interfaces/i-incident-checks.js';
import type { ISignal } from '../interfaces/i-signal.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** A component of an incident with its signal, as a query gives it. */
interface ISignalOfIncidentRow extends Pick<ISignal, 'state' | 'passingSince'> {
  name: string;
  /** Whether the signal belongs to this incident: the component failed while it was open. */
  isLinked: 0 | 1;
}

/** Reads what the checks say of the components of an incident (F50, design part 2 §6.4 and §6.5). */
export class IncidentCheckReadingService {
  /** @param reader - reads the database. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Reads what the checks say now.
   *
   * @param incidentId - the incident.
   * @returns what they say. It is over only when the checks saw this trouble: that they pass says nothing about a problem
   *   that they never found.
   */
  async read(incidentId: string): Promise<IIncidentChecks> {
    const rows = await this.reader.readAll<ISignalOfIncidentRow>({
      sql: `SELECT component.name, signal.state, signal.passingSince, signal.incidentId IS ?1 AS isLinked
  FROM incidentComponent
  JOIN component ON component.id = incidentComponent.componentId AND component.archivedAt IS NULL
  JOIN signal ON signal.componentId = component.id
  LEFT JOIN componentGroup ON componentGroup.id = component.groupId
  WHERE incidentComponent.incidentId = ?1
  ORDER BY COALESCE(componentGroup.position, component.position), component.groupId, component.position, component.id`,
      values: [incidentId],
    });
    const starts = rows.flatMap(({ passingSince }) => passingSince ?? []);
    return {
      watchedNames: rows.map(({ name }) => name),
      failingNames: rows
        .filter(({ state }) => state === SignalState.failing)
        .map(({ name }) => name),
      isOver:
        rows.some(({ isLinked }) => isLinked === 1) &&
        rows.every(({ state }) => state === SignalState.passing),
      passingSince: starts.length === 0 ? null : Math.max(...starts),
    };
  }
}
