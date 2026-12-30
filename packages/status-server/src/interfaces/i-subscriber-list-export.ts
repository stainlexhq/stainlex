import type { ISubscriber } from '@stainlex/status';

import type { ISubscriberExport } from './i-subscriber-export.js';

/** One subscriber in {@link ISubscriberListExport}: what their own file has, but for the emails. */
export interface IExportedSubscriber
  extends
    Omit<ISubscriberExport, 'emails'>,
    Pick<ISubscriber, 'channel' | 'componentIds' | 'id' | 'state'> {}

/**
 * Every subscriber, as an owner downloads them (F50, SP-88, design part 3 §17). The tokens of their links and the hashes of
 * their addresses are left out.
 */
export interface ISubscriberListExport {
  /** The subscribers, in the order in which they signed up. */
  subscribers: readonly IExportedSubscriber[];
}
