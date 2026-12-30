import { SubscriberChannel, SubscriberState } from '@stainlex/status';

import { SubscriberSortField } from '../enums/subscriber-sort-field.enum.js';

const { active, quarantined, unconfirmed } = SubscriberState;

/** The words of `state` that mean more than themselves. */
export const subscriberStates = { active, all: 'all' } as const;

/**
 * What the calls for subscribers can be narrowed to and sorted by: the words of Statuspage's API (retrieved 2026-12-30). An
 * imported subscriber who is `held` comes with `all` alone. `relevance`, which is for a search, is the order of the address.
 */
export const subscriberListChoices = {
  type: Object.values(SubscriberChannel),
  state: [active, unconfirmed, quarantined, subscriberStates.all],
  sortField: [...Object.values(SubscriberSortField), 'relevance'],
  sortDirection: ['asc', 'desc'],
} as const;
