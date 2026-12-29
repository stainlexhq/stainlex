import { ComponentStatus, IncidentImpact, IncidentState } from '@stainlex/status';

/** The states of an incident that is on the page and not over, in their usual order. */
export const openIncidentStates: readonly IncidentState[] = [
  IncidentState.investigating,
  IncidentState.identified,
  IncidentState.monitoring,
];

/** The states an update can give an incident that readers see. */
export const updateStates: readonly IncidentState[] = [
  ...openIncidentStates,
  IncidentState.resolved,
];

/** The states of an incident that is only the team's, and over or waved away. */
export const unpublishedEndStates: readonly IncidentState[] = [
  IncidentState.withdrawn,
  IncidentState.dismissed,
];

/** What an incident can say about a component, the best first. Maintenance is what planned downtime says. */
export const claimableStatuses: readonly ComponentStatus[] = [
  ComponentStatus.operational,
  ComponentStatus.degradedPerformance,
  ComponentStatus.partialOutage,
  ComponentStatus.majorOutage,
];

/** How bad a person can say an incident is. */
export const choosableImpacts: readonly IncidentImpact[] = [
  IncidentImpact.none,
  IncidentImpact.minor,
  IncidentImpact.major,
  IncidentImpact.critical,
];

/** How many components a new report lists at once. More are folded away, so that the message stays near. */
export const componentsInSight = 4;

/** Up to how many components a new report lists them all at once on a wide screen. */
export const componentsInWideSight = 12;

/** From how many past incidents on the list has a search. Fewer are seen at a glance. */
export const incidentsToSearch = 10;

/** How many components a row of the list names. An incident can have hundreds. */
export const componentsInRow = 5;

/** How many incidents one list shows. */
export const incidentsInList = 50;
