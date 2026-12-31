import { ComponentStatus, IncidentImpact, IncidentState } from '@stainlex/status';

// Instatus's words, each with ours (raw 19 §4 and §6, raw 21). One that is missing here is never guessed.

/** The states of a component. */
export const instatusStatuses: ReadonlyMap<string, ComponentStatus> = new Map([
  ['OPERATIONAL', ComponentStatus.operational],
  ['UNDERMAINTENANCE', ComponentStatus.underMaintenance],
  ['DEGRADEDPERFORMANCE', ComponentStatus.degradedPerformance],
  ['PARTIALOUTAGE', ComponentStatus.partialOutage],
  ['MAJOROUTAGE', ComponentStatus.majorOutage],
]);

/** The states of an incident, and of its updates but for {@link instatusPostmortem}. */
export const instatusIncidentStates: ReadonlyMap<string, IncidentState> = new Map([
  ['INVESTIGATING', IncidentState.investigating],
  ['IDENTIFIED', IncidentState.identified],
  ['MONITORING', IncidentState.monitoring],
  ['RESOLVED', IncidentState.resolved],
]);

/** The states of a maintenance and of its updates. One that was called off is `COMPLETED`, and `resolved` before its `start`. */
export const instatusMaintenanceStates: ReadonlyMap<string, IncidentState> = new Map([
  ['NOTSTARTEDYET', IncidentState.scheduled],
  ['INPROGRESS', IncidentState.inProgress],
  ['COMPLETED', IncidentState.completed],
]);

/** The impacts: Instatus gives the worst state that the incident ever gave a component. */
export const instatusImpacts: ReadonlyMap<string, IncidentImpact> = new Map([
  ['NONE', IncidentImpact.none],
  ['OPERATIONAL', IncidentImpact.none],
  ['UNDERMAINTENANCE', IncidentImpact.maintenance],
  ['DEGRADEDPERFORMANCE', IncidentImpact.minor],
  ['PARTIALOUTAGE', IncidentImpact.major],
  ['MAJOROUTAGE', IncidentImpact.critical],
]);

/** The states that a template of each type can have. */
export const instatusTemplateStates: ReadonlyMap<
  string,
  ReadonlyMap<string, IncidentState>
> = new Map([
  ['INCIDENT', instatusIncidentStates],
  ['MAINTENANCE', instatusMaintenanceStates],
]);

/** The state of the update that is a published postmortem. */
export const instatusPostmortem = 'POSTMORTEM';

/** What everybody may see says this of itself. Any other word, or none, is taken for private. */
export const instatusPublished = 'PUBLISHED';

/** The type of a page that everybody may read. */
export const instatusPublicPage = 'PUBLIC';
