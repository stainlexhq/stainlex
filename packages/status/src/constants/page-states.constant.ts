import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { PageState } from '../interfaces/i-page-state.js';

/** The mark of each status of a component (F50 look §7). */
export const stateByStatus: Record<ComponentStatus, PageState> = {
  [ComponentStatus.operational]: 'ok',
  [ComponentStatus.underMaintenance]: 'maintenance',
  [ComponentStatus.degradedPerformance]: 'degraded',
  [ComponentStatus.partialOutage]: 'partial',
  [ComponentStatus.majorOutage]: 'major',
};

/** The mark of an open incident that names no failing part, by its impact. */
export const stateByImpact: Record<IncidentImpact, PageState> = {
  [IncidentImpact.none]: 'unknown',
  [IncidentImpact.minor]: 'degraded',
  [IncidentImpact.major]: 'partial',
  [IncidentImpact.critical]: 'major',
  [IncidentImpact.maintenance]: 'maintenance',
};

/** The impacts of an incident, the worst first. */
export const impactsFromWorst: readonly IncidentImpact[] = [
  IncidentImpact.critical,
  IncidentImpact.major,
  IncidentImpact.minor,
  IncidentImpact.none,
];

/** The statuses that are trouble, the worst first. Maintenance alone is none (F50, design part 2 §8.4). */
export const troubleStatuses: readonly ComponentStatus[] = [
  ComponentStatus.majorOutage,
  ComponentStatus.partialOutage,
  ComponentStatus.degradedPerformance,
];
