import type { EventKind } from '../enums/event-kind.enum.js';
import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteEventComponent } from './i-site-event-component.js';
import type { ISiteEventUpdate } from './i-site-event-update.js';
import type { ISitePostmortem } from './i-site-postmortem.js';

/** An incident or a planned downtime as the public sees it (F50, design part 2 §7 and §8). */
export interface ISiteEvent {
  /** Its id, which is in its address and never changes. */
  id: string;
  /** Which of the two it is. */
  kind: EventKind;
  /** Where it stands. */
  state: PublicEventState;
  /** Its name. */
  name: string;
  /** How bad it is: what the team set, else what was worked out. */
  impact: IncidentImpact;
  /** When it came on the page. A draft's earlier beginnings are not told. */
  publishedAtMs: number;
  /** When it was last changed. */
  updatedAtMs: number;
  /** When it began. For downtime that has not, `scheduledForMs` says when it will. */
  startedAtMs: number;
  /** When it was first only watched; `null` if it never was. */
  monitoringAtMs: number | null;
  /** When it ended; `null` while it is open. */
  resolvedAtMs: number | null;
  /** Downtime's planned start; `null` for an incident. */
  scheduledForMs: number | null;
  /** Downtime's planned end; `null` for an incident. */
  scheduledUntilMs: number | null;
  /** What the team wrote afterwards; `null` until they publish it. */
  postmortem: ISitePostmortem | null;
  /** The components it names, in the page's order, those no longer on the page last. */
  components: ISiteEventComponent[];
  /** Its public updates, newest first. */
  updates: ISiteEventUpdate[];
}
