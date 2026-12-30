import type { IncidentState } from '../enums/incident-state.enum.js';
import type { TemplateKind } from '../enums/template-kind.enum.js';

/** What a person sets on a template: a ready text for an incident or for planned downtime (F50, SP-40, SP-64). */
export interface ITemplateFields {
  /** What the team calls it in its list. */
  name: string;
  /** What it is for. It cannot change once the template is made. */
  kind: TemplateKind;
  /** The title the incident or downtime gets. */
  title: string;
  /** The text of its first update, in Markdown. */
  body: string;
  /** The state it starts in: one of `templateStates` for its kind. */
  state: IncidentState;
  /** The components it is about, in the page's order. One that has left the page is not used. */
  componentIds: readonly string[];
  /** Whether the people who follow the page are told by default. */
  isTold: boolean;
}
