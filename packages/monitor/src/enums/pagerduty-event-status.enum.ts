/**
 * How one PagerDuty event ended (F48, M17 design §5.6, controller ruling R18; PD-OVR): what decides whether the next
 * run sends it again.
 */
export enum PagerDutyEventStatus {
  /** PagerDuty accepted it (`2xx`). */
  delivered = 'delivered',
  /** It failed in a way worth repeating (`429`, `5xx`, or no response); the next run decides it again. */
  retryable = 'retryable',
  /** PagerDuty refused it for good (`400` and every other status); the same body would be refused again. */
  refused = 'refused',
}
