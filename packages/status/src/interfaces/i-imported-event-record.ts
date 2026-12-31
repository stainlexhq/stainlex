import type { EventKind } from '../enums/event-kind.enum.js';
import type { IComponentClaim } from './i-component-claim.js';
import type { IDowntime } from './i-downtime.js';
import type { IIncident } from './i-incident.js';
import type { ISitePostmortem } from './i-site-postmortem.js';
import type { ITeamReminders } from './i-team-reminders.js';

/** An imported incident or downtime with all that follows from its updates, ready to be written (F50, design part 3 §13). */
export interface IImportedEventRecord {
  /** Which of the two it is. */
  kind: EventKind;
  /** The incident; downtime has its window and its steps too. */
  event: IIncident & Partial<Pick<IDowntime, 'scheduledFor' | 'scheduledUntil' | 'steps'>>;
  /** What it claimed for each component, and when. */
  claims: readonly IComponentClaim[];
  /** Its postmortem; `null` for none. */
  postmortem: ISitePostmortem | null;
  /** As in `IImportedIncident`. */
  isPostmortemUnproven?: boolean;
  /** What the team counts as told of it; `null` for nothing. */
  reminders: ITeamReminders | null;
}
