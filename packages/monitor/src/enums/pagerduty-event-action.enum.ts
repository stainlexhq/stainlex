/**
 * The `event_action` a PagerDuty channel sends (F48, M17 design §5.6, appendix §D.1; PagerDuty Events API v2, PD-SEND
 * and PD-REF, confirmed by task 1200, G1). PagerDuty also accepts `acknowledge`, which the monitor never sends.
 */
export enum PagerDutyEventAction {
  /** Opens an incident, or adds to the open one with the same `dedup_key`. */
  trigger = 'trigger',
  /** Closes the incident with the same `dedup_key`. */
  resolve = 'resolve',
}
