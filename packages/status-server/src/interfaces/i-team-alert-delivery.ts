import type { ITeamAlerter } from '../ports/team-alerter.port.js';
import type { ITeamAlertOutcome } from './i-team-alert-outcome.js';

/** One channel's answer to one message (F50, design part 1 §3). */
export interface ITeamAlertDelivery {
  /** The channel. */
  alerter: ITeamAlerter;
  /** What the attempt came to. */
  outcome: ITeamAlertOutcome;
}
