import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiResourceDoc } from '../interfaces/i-api-call-doc.js';
import type { IOpenApiParameter } from '../interfaces/i-open-api-document.js';
import { referToAnswer, referToAnswers } from './api-answer-schemas.constant.js';
import { apiBodySchemas } from './api-body-schemas.constant.js';
import { describeIdParameter } from './api-parameter-docs.constant.js';
import { apiRules } from './api-rules.constant.js';
import {
  subscriberListChoices as choices,
  subscriberStates,
} from './subscriber-list-choices.constant.js';

const scope = RouteScope.admin;

const subscriberId: readonly IOpenApiParameter[] = [
  describeIdParameter('subscriber_id', 'The id of the subscriber, from the list of subscribers.'),
];

/** @returns a parameter that takes one word of a list. */
function describeChoice(
  name: string,
  description: string,
  words: readonly string[],
  usual?: string,
): IOpenApiParameter {
  const schema = {
    type: 'string',
    enum: words,
    ...(usual === undefined ? {} : { default: usual }),
  };
  return { name, in: 'query', description, schema };
}

const filters: readonly IOpenApiParameter[] = [
  describeChoice('type', 'Only those who are told in this way.', choices.type),
  describeChoice(
    'state',
    'Only those in this state. `all` also has those who wait for a later version.',
    choices.state,
    subscriberStates.active,
  ),
];

const listParameters: readonly IOpenApiParameter[] = [
  {
    ...{ name: 'q', in: 'query', schema: { type: 'string' } },
    description:
      'Only those with this text in their address or number. It is part of the URL, which proxies and servers on the way keep in their logs, so do not send a whole email address in it.',
  },
  ...filters,
  {
    ...{ name: 'page', in: 'query' },
    description: 'Which part of the list, from 0. The other lists count from 1, as at Statuspage.',
    schema: { type: 'integer', minimum: 0, default: 0 },
  },
  {
    ...{ name: 'after', in: 'query', schema: { type: 'string' } },
    description:
      'For reading everybody: the `id` of the last subscriber you have, and empty for the first part. The list is then by `id`, and `page` and the sorting do not count. With `page`, you miss somebody whenever others leave meanwhile.',
  },
  {
    ...{ name: 'limit', in: 'query' },
    description: `How many entries at once, ${String(apiRules.maxListEntries)} at most.`,
    schema: {
      ...{ type: 'integer', minimum: 1 },
      ...{ maximum: apiRules.maxListEntries, default: apiRules.maxListEntries },
    },
  },
  describeChoice(
    'sort_field',
    'By what to sort. `primary` is the address, and so is `relevance`.',
    choices.sortField,
    'primary',
  ),
  describeChoice('sort_direction', 'Up or down.', choices.sortDirection, 'asc'),
];

const path = '/subscribers/{subscriber_id}';

/** The calls for subscribers (F50, D264, task 1795): those of `ApiSubscriberService`. */
export const apiSubscriberDocs: IApiResourceDoc = {
  name: 'Subscribers',
  text: 'Who gets status updates. These calls show and change personal data, so each needs a key with the scope `admin`. Do not give such a key to an agent.',
  calls: [
    {
      ...{ id: 'listSubscribers', method: 'get', path: '/subscribers', scope },
      title: 'List the subscribers',
      text: 'The active ones, by their address, unless you say otherwise. The page counts from 0.',
      parameters: listParameters,
      answer: { status: 200, text: 'The subscribers.', schema: referToAnswers('Subscriber') },
    },
    {
      ...{ id: 'countSubscribers', method: 'get', path: '/subscribers/count', scope },
      title: 'Count the subscribers',
      text: 'How many there are of each kind: the active ones, unless you say otherwise.',
      parameters: filters,
      answer: { status: 200, text: 'The counts.', schema: referToAnswer('SubscriberCount') },
    },
    {
      ...{ id: 'getSubscriber', method: 'get', path, scope },
      title: 'Get a subscriber',
      text: 'One subscriber, whatever their state.',
      parameters: subscriberId,
      answer: { status: 200, text: 'The subscriber.', schema: referToAnswer('Subscriber') },
    },
    {
      ...{ id: 'createSubscriber', method: 'post', path: '/subscribers', scope },
      title: 'Add a subscriber',
      text: 'Sends the person an email that asks them to confirm. Until they do, their `state` is `unconfirmed` and they get nothing else; after 7 days without an answer they are deleted. `skip_confirmation_notification`, which spares the question at Statuspage, changes nothing. Somebody who has left or was deleted is not asked, and answers 422. One address is asked once in 10 minutes and three times in 24 hours; over that it answers 429. It works once a test email has passed, see Subscribers in the admin.',
      body: {
        schema: apiBodySchemas.newSubscriber,
        examples: {
          'For everything': { subscriber: { email: 'ada@example.com' } },
          'For one component': {
            subscriber: { email: 'ada@example.com', component_ids: ['COMPONENT_ID'] },
          },
        },
      },
      answer: { status: 201, text: 'The new subscriber.', schema: referToAnswer('Subscriber') },
    },
    {
      ...{ id: 'updateSubscriber', method: 'patch', path, scope },
      title: 'Change what a subscriber gets',
      text: 'Takes the components in place of those before. Without `component_ids` the person gets everything on the page.',
      parameters: subscriberId,
      body: {
        schema: apiBodySchemas.subscriberChange,
        examples: { 'One component': { component_ids: ['COMPONENT_ID'] } },
      },
      answer: {
        ...{ status: 200, text: 'The subscriber as they are now.' },
        schema: referToAnswer('Subscriber'),
      },
    },
    {
      ...{ id: 'deleteSubscriber', method: 'delete', path, scope },
      title: 'Delete a subscriber',
      text: 'Deletes everything about them at once, and sends them nothing. Only a code made from the address stays, so that nobody but the person can bring them back.',
      parameters: subscriberId,
      answer: {
        ...{ status: 200, text: 'The subscriber as they were.' },
        schema: referToAnswer('Subscriber'),
      },
    },
  ],
};
