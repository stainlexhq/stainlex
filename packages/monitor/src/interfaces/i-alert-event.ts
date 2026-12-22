import type { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import type { IAlertScope } from './i-alert-scope.js';

/**
 * One message a channel sends about a run (F48, M17 appendix §A.1 and §A.2): what it reports, the checks it is
 * about, and the run it comes from. A channel plans them (`IAlertChannel.planEvents`) and delivers each on its own,
 * so each becomes one `IDeliveryResult`.
 */
export interface IAlertEvent {
  /** What the message reports; it becomes the delivery's `event`. */
  kind: AlertEventKind;
  /** The names of the checks the message is about, sorted; they become the delivery's `checks`. */
  checks: readonly string[];
  /** The run and the channel's checks the message is rendered from. */
  scope: IAlertScope;
}
