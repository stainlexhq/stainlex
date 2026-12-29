/**
 * The public surface `@stainlex/status/preview`: the rules by which the public page draws an incident, for the script of the
 * admin, which shows them while somebody types (F50, look guide §6, `.preview`). It imports nothing that a browser lacks.
 */
export { drawMarkdown } from './services/draw-markdown.function.js';
export { ComponentStatus } from './enums/component-status.enum.js';
export { IncidentImpact } from './enums/incident-impact.enum.js';
export { resolveIncidentState } from './services/event-state.function.js';
