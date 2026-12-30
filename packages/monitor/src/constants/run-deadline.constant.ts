import { heartbeatPingAttempts, heartbeatPingTimeoutMs } from './heartbeat.constant.js';
import { quorumSettleTimeoutMs } from './quorum.constant.js';
import { slackDefaultRetryAfterMs, slackPostTimeoutMs } from './slack-delivery.constant.js';

/**
 * How long AWS Lambda and Cloud Run let one run take, in milliseconds: `Timeout: 300` and `timeoutSeconds: 300` in the
 * deploy templates.
 */
export const serverlessHostTimeLimitMs = 300_000;

/**
 * How long a run may still send alerts once its checks have ended at the deadline, in milliseconds: 50 s, a POST that
 * times out, the default wait after it and a second POST (10 + 30 + 10).
 */
export const alertTimeReserveMs = 2 * slackPostTimeoutMs + slackDefaultRetryAfterMs;

/**
 * The time kept for the state, the history, the dashboard and the HTML report, in milliseconds. An estimate, not a
 * bound: a store answers in well under a second, and the state, which is written first, may use what the heartbeat and
 * the spare leave too.
 */
const writeTimeReserveMs = 25_000;

/** The time kept for what the run's clock does not see, in milliseconds: the lease, the start and the last answer. */
const spareTimeReserveMs = 10_000;

/**
 * How long before its host's limit a run sends its last alert, in milliseconds: 55 s, for the writes (25 s), the
 * heartbeat's two pings (2 x 10 s) and the spare (10 s).
 */
export const alertsEndBeforeLimitMs =
  writeTimeReserveMs + heartbeatPingAttempts * heartbeatPingTimeoutMs + spareTimeReserveMs;

/**
 * How long before its host's limit a run stops its checks, in milliseconds: 115 s, for the quorum (10 s), the alerts
 * (50 s) and the 55 s of {@link alertsEndBeforeLimitMs}. Under a limit of 300 s the checks have 185 s, which is six
 * rounds of checks that hang for 30 s each.
 */
export const checksEndBeforeLimitMs =
  quorumSettleTimeoutMs + alertTimeReserveMs + alertsEndBeforeLimitMs;

/** The time kept for one try of each channel still to come, in milliseconds, so a dead channel cannot use it all. */
export const channelTimeReserveMs = slackPostTimeoutMs;

/** The reason of an alert the run had no time left to send or to see answered. */
export const alertDeadlineReason =
  'the run reached its time limit before the message was delivered';
