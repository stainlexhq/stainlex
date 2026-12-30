import type { ISubscriber } from '@stainlex/status';

/** Somebody whom a command on the server names, by the address or by the id. */
export interface IFoundSubscriber extends Pick<ISubscriber, 'channel' | 'id' | 'state'> {
  /** The page they get status updates about. */
  pageId: string;
}
