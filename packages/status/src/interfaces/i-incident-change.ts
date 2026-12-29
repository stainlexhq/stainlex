import type { IIncidentFields } from './i-incident-fields.js';
import type { IIncidentUpdateFields } from './i-incident-update-fields.js';

/**
 * A change to an incident, and what is said with it, in one write (F50, design part 2 §7, appendix §D). A field left out
 * stays. With a message, another state or something about a component, the change also adds an update.
 */
export interface IIncidentChange extends Partial<IIncidentFields>, IIncidentUpdateFields {
  /** Components the incident is about whose status nobody says. One it does not name yet is said to work. */
  namedComponentIds?: readonly string[];
  /** What readers are told when the change adds an update and nobody wrote a text, nor the draft that it publishes has one. */
  usualMessage?: string;
}
