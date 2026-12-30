import type { ISubscriber } from '@stainlex/status';

/** A subscriber in a list of the admin (F50, design appendix §D, screen 10). Personal data: owners alone see it. */
export interface IListedSubscriber extends Pick<
  ISubscriber,
  'address' | 'channel' | 'createdAt' | 'id' | 'isWholePage' | 'state'
> {
  /** How many components they chose; none for the whole page. */
  componentCount: number;
}

/** Which subscribers a list has. */
export interface ISubscriberFilter {
  /** Only those who are told in this way. */
  channel?: ISubscriber['channel'] | undefined;
  /** Only those whose subscription stands like this. */
  state?: ISubscriber['state'] | undefined;
  /** Only those with this in their address, in any case. */
  text?: string | undefined;
}

/** One part of a list. */
export interface ISubscriberListQuery extends ISubscriberFilter {
  /** How many to leave out from the start. */
  offset: number;
  /** How many at most. */
  count: number;
}

/** One part of a list, and how long the whole is. */
export interface ISubscriberListPart {
  /** The subscribers, the newest first. */
  subscribers: readonly IListedSubscriber[];
  /** How many the whole list has. */
  total: number;
}

/** How many subscribers are told in one way and stand alike. */
export interface ISubscriberCount extends Pick<ISubscriber, 'channel' | 'state'> {
  /** How many. */
  count: number;
}
