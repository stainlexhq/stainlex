import type { StatusConfigPart } from '@stainlex/status';

import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { ITeamAlertOutcome } from '../interfaces/i-team-alert-outcome.js';

/**
 * One channel that tells the team (F50, design part 1 §3): a Slack webhook, email, or Teams.
 *
 * @remarks
 * Each channel is tried alone, so one that fails never stops another.
 */
export interface ITeamAlerter {
  /** The channel's name in a log line and a diagnostic, such as `slack`; never its address. */
  readonly channel: string;

  /** The part of `status.yml` it is, so that the team hears from the others when it fails. */
  readonly part: StatusConfigPart;

  /**
   * Makes one attempt to tell the team.
   *
   * @param alert - what to say.
   * @returns whether the channel took it; a refusal or a network error is the outcome, never a rejection.
   */
  tell(alert: ITeamAlert): Promise<ITeamAlertOutcome>;
}
