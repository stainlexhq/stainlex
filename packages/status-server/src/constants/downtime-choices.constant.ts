import { IncidentState } from '@stainlex/status';

/** The states of downtime that has begun and is not over. */
export const runningStates: readonly IncidentState[] = [
  IncidentState.inProgress,
  IncidentState.verifying,
];

/** The states of downtime that is over, or was never done. */
export const endedStates: readonly IncidentState[] = [
  IncidentState.completed,
  IncidentState.cancelled,
];

/** How many components the form lists at once. More are folded away, so that the time stays near. */
export const componentsToTick = 11;

/** How many downtimes one list shows. */
export const downtimesInList = 50;
