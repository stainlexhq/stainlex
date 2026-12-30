import type { ISubscriber } from './i-subscriber.js';

/** The person a mail goes to (F50, task 1792), and what they chose to hear of. */
export interface IMailSubscriber extends Pick<ISubscriber, 'address' | 'linkToken'> {
  /** The names of the components they chose; `null` for the whole page. */
  componentNames: readonly string[] | null;
}
