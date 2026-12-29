import type { IDowntimeFields } from './i-downtime-fields.js';
import type { IDowntimeUpdateFields } from './i-downtime-update-fields.js';

/**
 * A change to a planned downtime, such as a later end (F50, design part 2 §8.3). A field left out stays. With a message or
 * another state, the change also adds an update, which readers see.
 */
export interface IDowntimeChange extends Partial<IDowntimeFields>, IDowntimeUpdateFields {
  /** The team's own data about it, a JSON object; `null` for none. */
  metadataJson?: string | null;
  /** Components its maker speaks of. The downtime must be about each of them, once the change is made. */
  spokenOfIds?: readonly string[];
}
