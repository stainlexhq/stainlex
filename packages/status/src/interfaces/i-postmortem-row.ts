import type { IncidentState } from '../enums/incident-state.enum.js';

/** The state of an incident with its postmortem, as the database has them (F50, appendix §A, table `incident`). */
export interface IPostmortemRow {
  /** Where the incident stands: only a resolved one takes a postmortem. */
  state: IncidentState;
  /** The text, in Markdown; `null` for none. */
  text: string | null;
  /** When it came out, in milliseconds since 1970; `null` for none. */
  publishedAtMs: number | null;
}
