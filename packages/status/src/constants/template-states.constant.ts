import { IncidentState } from '../enums/incident-state.enum.js';
import { TemplateKind } from '../enums/template-kind.enum.js';

/**
 * The states a template may name, for each kind (F50, design part 2 §7). An incident that is made from a template is open,
 * so it is never one that ends; planned downtime is made scheduled.
 */
export const templateStates: Readonly<Record<TemplateKind, readonly IncidentState[]>> = {
  [TemplateKind.incident]: [
    IncidentState.investigating,
    IncidentState.identified,
    IncidentState.monitoring,
  ],
  [TemplateKind.downtime]: [IncidentState.scheduled],
};
