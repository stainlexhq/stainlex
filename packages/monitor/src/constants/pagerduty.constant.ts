import { PagerDutySeverity } from '../enums/pagerduty-severity.enum.js';

/** The Events API v2 endpoint every PagerDuty event is posted to (F48, M17 design §5.6, appendix §D.1; PD-REF). */
export const pagerDutyEventsUrl = 'https://events.pagerduty.com/v2/enqueue';

/** How long one POST to PagerDuty may take, in milliseconds. */
export const pagerDutyPostTimeoutMs = 10_000;

/** The longest `dedup_key` PagerDuty takes, in characters (PD-SEND). */
export const pagerDutyDedupKeyMaxLength = 255;

/** The longest `payload.summary` PagerDuty takes, in characters (PD-SEND). */
export const pagerDutySummaryMaxLength = 1024;

/** The `dedup_key` prefix of a channel that sets no `dedupKeyPrefix` (M17 design §5.6, G-12). */
export const pagerDutyDefaultDedupKeyPrefix = 'stainlex';

/** The severity of a channel that sets none (M17 design §5.6). */
export const pagerDutyDefaultSeverity = PagerDutySeverity.error;

/** The lowest status that means PagerDuty accepted an event (`202` in practice; PD-REF). */
export const pagerDutyAcceptedStatusFloor = 200;

/** The first status above the accepted range. */
export const pagerDutyAcceptedStatusCeiling = 300;

/** The status PagerDuty answers when events for a routing key arrive too fast; retried (PD-OVR). */
export const pagerDutyTooManyRequestsStatus = 429;

/** The lowest server-error status; this and every status above it is retried (PD-OVR). */
export const pagerDutyServerErrorStatus = 500;
