import type { ISubscriber } from '@stainlex/status';

import type { SubscriberSortField } from '../enums/subscriber-sort-field.enum.js';

/** A subscriber in a list of the admin (F50, design appendix §D, screen 10). Personal data: owners alone see it. */
export interface IListedSubscriber extends Pick<
  ISubscriber,
  'address' | 'channel' | 'componentIds' | 'createdAt' | 'id' | 'isWholePage' | 'state'
> {
  /** Since when the address refuses our messages; `null` while it does not. */
  quarantinedAt: number | null;
}

/** Which subscribers a list has. */
export interface ISubscriberFilter {
  /** Only the one with this id. */
  id?: string | undefined;
  /** Only those who are told in this way. */
  channel?: ISubscriber['channel'] | undefined;
  /** Only those whose subscription stands like this. */
  state?: ISubscriber['state'] | undefined;
  /** Only those with this in their address, in any case. */
  text?: string | undefined;
}

/** The order of a list. */
export interface ISubscriberSort {
  /** By what. */
  field: SubscriberSortField;
  /** Whether the last comes first. */
  isDescending: boolean;
}

/** One part of a list, as Statuspage's API counts it: whoever leaves meanwhile moves the others. */
export interface ISubscriberListQuery extends ISubscriberFilter {
  /** How many to leave out from the start. */
  offset: number;
  /** How many at most. */
  count: number;
  /** The order; the newest first when left out. */
  sort?: ISubscriberSort;
}

/** Where a part of the list with the newest first begins: beside somebody, who need not be there any more. */
export interface ISubscriberPlace extends Pick<ISubscriber, 'createdAt' | 'id'> {
  /** Whether the part before them is wanted, and not the one after them. */
  isNewer: boolean;
}

/** One part of a list, and how long the whole is. */
export interface ISubscriberListPart {
  /** The subscribers, in the order that was asked for. */
  subscribers: readonly IListedSubscriber[];
  /** How many the whole list has. */
  total: number;
}

/** One part of the list with the newest first. */
export interface INewestSubscribers extends ISubscriberListPart {
  /** Which place in the whole list the first of the part has, from 1. */
  firstNumber: number;
}

/** How many subscribers are told in one way and stand alike. */
export interface ISubscriberCount extends Pick<ISubscriber, 'channel' | 'state'> {
  /** How many. */
  count: number;
}
