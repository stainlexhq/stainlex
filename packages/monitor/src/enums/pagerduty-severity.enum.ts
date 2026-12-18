/**
 * The severity a PagerDuty channel sends with a trigger (F48, M17 appendix §B; PagerDuty Events API v2, PD-SEND,
 * confirmed by task 1200, G6).
 */
export enum PagerDutySeverity {
  /** PagerDuty's `critical`. */
  critical = 'critical',
  /** PagerDuty's `error`. */
  error = 'error',
  /** PagerDuty's `warning`. */
  warning = 'warning',
  /** PagerDuty's `info`. */
  info = 'info',
}
