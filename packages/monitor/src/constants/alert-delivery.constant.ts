import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { slackPostSpacingMs } from './slack-delivery.constant.js';

/**
 * Least gap between two messages to one destination of a channel kind, in milliseconds (F48, M17 design §5.4): Slack's
 * about one post per second per webhook (design §6); `0` for a kind with no documented spacing.
 */
export const alertPostSpacingMs: Readonly<Record<AlertChannelKind, number>> = {
  [AlertChannelKind.slack]: slackPostSpacingMs,
  [AlertChannelKind.email]: 0,
  [AlertChannelKind.pagerduty]: 0,
  [AlertChannelKind.webhook]: 0,
};

/**
 * Who answers a channel kind's messages, as a delivery's reason names it when a `Retry-After` is over the limit
 * (`Slack asked to retry after 61 s, …`, task 940).
 */
export const alertProviderNames: Readonly<Record<AlertChannelKind, string>> = {
  [AlertChannelKind.slack]: 'Slack',
  [AlertChannelKind.email]: 'The SMTP relay',
  [AlertChannelKind.pagerduty]: 'PagerDuty',
  [AlertChannelKind.webhook]: 'The webhook',
};
