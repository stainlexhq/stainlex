import { IncidentState } from '../enums/incident-state.enum.js';

/**
 * The states in which an incident or a planned downtime claims a status for each of its components (F50, design part 1
 * §4.3, appendix 2 §I). In every other state, such as `draft`, `scheduled` or `resolved`, its rows in `incidentComponent`
 * claim nothing.
 */
export const claimingStates: readonly IncidentState[] = [
  ...[IncidentState.investigating, IncidentState.identified, IncidentState.monitoring],
  ...[IncidentState.inProgress, IncidentState.verifying],
];
