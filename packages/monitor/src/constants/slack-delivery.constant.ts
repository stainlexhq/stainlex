/** Least gap between two posts to one webhook, in milliseconds: about one per second per channel (design §6). */
export const slackPostSpacingMs = 1100;

/** How long to wait after a `429` that carried no `Retry-After`, in milliseconds (design §6; UNCONFIRMED whether Slack sends it). */
export const slackDefaultRetryAfterMs = 30_000;

/**
 * The longest `Retry-After` a `429` may ask for, in milliseconds; a longer one fails that delivery at once, so a run
 * never waits minutes on Slack (task 940's review).
 */
export const slackMaxRetryAfterMs = 60_000;

/** How many times a `429` is retried before the delivery is marked failed (design §6). */
export const slackMaxRetries = 2;

/** The status Slack answers with when a webhook is posted to too fast. */
export const slackTooManyRequestsStatus = 429;

/** How long one POST to a webhook may take, in milliseconds. */
export const slackPostTimeoutMs = 10_000;
