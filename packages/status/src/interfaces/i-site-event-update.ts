import type { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteStatusChange } from './i-site-status-change.js';

/** One public update of an event (F50, design part 2 §7). */
export interface ISiteEventUpdate {
  /** Its id. */
  id: string;
  /** The state the event had with it. */
  state: PublicEventState;
  /** Its text, in Markdown. */
  text: string;
  /** The time the page shows for it. */
  displayAtMs: number;
  /** When it was written. */
  createdAtMs: number;
  /** When its text was last corrected; `null` if never. The page then says "edited". */
  editedAtMs: number | null;
  /** What it changed about components, in the page's order. */
  components: ISiteStatusChange[];
}
