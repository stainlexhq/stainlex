import type { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';

/**
 * One alert channel of a run: renders and sends its messages (F48, M17 appendix §A.1, design §5.4).
 *
 * @remarks
 * `NotificationService` is the fan-out: per channel it asks for the run's events, then delivers each with the
 * bounded retry and records one `IDeliveryResult` per event. A channel never retries, never throws for a refusal and
 * never returns a secret: its reason is redacted. The module part `alertChannels` builds one per route; adapters are
 * `services/*.alert-channel.ts` (`SlackAlertChannel` first).
 */
export interface IAlertChannel {
  /** The channel's kind; it becomes each delivery's `kind`. */
  readonly kind: AlertChannelKind;
  /**
   * The `{{env.NAME}}` reference of where the channel sends, never its value: two messages to one destination are
   * spaced by the kind's `alertPostSpacingMs`, and a Slack channel's notification names it as its `webhook`.
   */
  readonly destination: string;

  /**
   * Decides what the channel says about the run, without sending.
   *
   * @param scope - the run, the checks routed to the channel and their changes, the links and the environment.
   * @returns one event per message to send, in send order; none when nothing routed here calls for a message.
   */
  planEvents(scope: IAlertScope): IAlertEvent[];

  /**
   * Renders one event and makes one attempt to send it.
   *
   * @param event - one of `planEvents`' events.
   * @param signal - aborts the send.
   * @returns what the attempt came to; a refusal, an unset secret or a network error is the outcome, never a rejection.
   */
  deliver(event: IAlertEvent, signal: AbortSignal): Promise<IDeliveryOutcome>;
}
