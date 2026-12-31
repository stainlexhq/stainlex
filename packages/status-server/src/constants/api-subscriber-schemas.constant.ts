import { SubscriberChannel, SubscriberState } from '@stainlex/status';

import type { IOpenApiSchema } from '../interfaces/i-open-api-document.js';
import { describeText as text, describeWhole } from '../services/describe-api-shape.function.js';

const optional = (description: string, example: string | null, format = {}): IOpenApiSchema => ({
  ...{ type: ['string', 'null'], ...format, description, examples: [example] },
});
const count = (description: string, example: number): IOpenApiSchema => ({
  ...{ type: 'integer', minimum: 0, description, examples: [example] },
});

/** What we do not have, or not yet. A script written for Statuspage finds the key all the same. */
const missingText = 'Not used here: always `null`.';

const dateTime = { format: 'date-time' };

/** `Subscriber`, the shape of `IApiSubscriber` (F50, task 1795). */
export const apiSubscriberSchema = describeWhole('Somebody who gets status updates.', {
  id: text('Their id.', 'SUBSCRIBER_ID'),
  skip_confirmation_notification: {
    type: 'boolean',
    description: 'Not used here: always `false`. Whoever is new is always asked to confirm.',
    examples: [false],
  },
  mode: {
    ...{ type: 'string', enum: Object.values(SubscriberChannel) },
    description:
      'How they are told. Only `email` gets anything yet; the others come from an import and wait.',
    examples: [SubscriberChannel.email],
  },
  email: optional('Their address; `null` for any other `mode`.', 'ada@example.com'),
  endpoint: optional('The address of a webhook.', null),
  phone_number: optional('The number for text messages.', null),
  phone_country: optional(missingText, null),
  display_phone_number: optional('The same number.', null),
  obfuscated_channel_name: optional(missingText, null),
  workspace_name: optional(missingText, null),
  quarantined_at: optional('Since when their address refuses emails.', null, dateTime),
  purge_at: optional('When somebody whose address refuses emails is deleted.', null, dateTime),
  components: {
    type: 'array',
    description:
      'The ids of the components they chose. An empty list alone does not mean everything on the page: see `whole_page`.',
    items: { type: 'string' },
    examples: [['COMPONENT_ID']],
  },
  page_access_user_id: optional(missingText, null),
  created_at: {
    ...{ type: 'string', ...dateTime, description: 'When they were asked for.' },
    examples: ['2027-01-10T22:00:00.000Z'],
  },
  whole_page: {
    type: 'boolean',
    description:
      'Whether they get everything on the page. `false` with no components: nothing is left of what they chose, and they get nothing. Statuspage does not have this key.',
    examples: [false],
  },
  state: {
    ...{ type: 'string', enum: Object.values(SubscriberState) },
    description:
      'Where it stands. Only `active` gets status updates. Statuspage does not have this key.',
    examples: [SubscriberState.active],
  },
});

/** `SubscriberCount`, the shape of `IApiSubscriberCount`. */
export const apiSubscriberCountSchema = describeWhole(
  'How many subscribers there are of each kind.',
  {
    email: count('Those who get emails.', 412),
    sms: count('Those who get text messages.', 0),
    webhook: count('Webhooks.', 0),
    integration_partner: count('Not used here: always 0.', 0),
    slack: count('Those in Slack.', 0),
    teams: count('Those in Microsoft Teams.', 0),
  },
);
