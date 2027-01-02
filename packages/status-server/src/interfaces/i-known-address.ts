import type { SubscriberState } from '@stainlex/status';

/** An address that somebody typed, as the database knows it (F50, design part 2 §10.1). Nothing of it may show in an answer. */
export interface IKnownAddress {
  /** The page. */
  pageId: string;
  /** The keyed hash of the address. */
  addressHash: string;
  /** The same for its mailbox, without a tag such as `+work`: what the limits of mails count. */
  mailboxHash: string;
  /** Where its subscription stands; `null` when it has none. */
  state: SubscriberState | null;
}
