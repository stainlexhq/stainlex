import type { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';

/**
 * What came of one PagerDuty event a run sent for one check (F48, M17 design §5.6, G-11): what
 * `CheckTransitionService.applyIncidentOutcomes` folds into the check's `openIncidents`.
 */
export interface IPagerDutyIncidentOutcome {
  /** The check's name. */
  checkName: string;
  /** The PagerDuty channel's name in `monitors/config.yml`. */
  channelName: string;
  /** The event that was sent. */
  action: PagerDutyEventAction;
  /** Whether PagerDuty accepted it; an event not accepted leaves `openIncidents` as it was. */
  isDelivered: boolean;
}
