import type { SubscriberChannel } from '../enums/subscriber-channel.enum.js';
import type { SubscriberState } from '../enums/subscriber-state.enum.js';

/** The proof that a person agreed (F50, design part 3 §17, column `consentJson`). It never holds their IP address. */
export interface ISubscriberConsent {
  /** When, in milliseconds since 1970. */
  at: number;
  /** The words they agreed to. */
  text: string;
  /** Where: the page's form, or the import they came with. */
  source: string;
  /**
   * Whether the person said it here themselves, by the link in an email. Only `SubscriptionService.confirm` and
   * `SubscriberRecordService.change` write it. An import never does, whatever its file says, and nothing goes by the words instead.
   */
  isOwn?: true;
  /**
   * The service whose import brought them, when it says nowhere who has left: whoever is missing in its list later is told by this.
   * {@link at} is then the day of the reading, and says nothing of when they agreed. Their own yes takes its place.
   */
  importSource?: string;
  /** The id of the page there. */
  importPageId?: string;
}

/**
 * Somebody who is told of incidents (F50, appendix §A, table `subscriber`).
 *
 * @remarks
 * Personal data. Only its `id` may be in a log line, an error or the change log, never the address.
 */
export interface ISubscriber {
  /** Its id: 12 characters, or up to 40 when it was imported. */
  id: string;
  /** How they are told. */
  channel: SubscriberChannel;
  /** Where: for email, the address to send to. */
  address: string;
  /** Where the subscription stands. */
  state: SubscriberState;
  /** Whether they are told of everything; else of the incidents that touch {@link componentIds}. */
  isWholePage: boolean;
  /** The components they chose; none for the whole page. */
  componentIds: readonly string[];
  /** The random part of their own links. Whoever has it can change and end the subscription, so it is a secret. */
  linkToken: string;
  /** When they asked, in milliseconds since 1970. An unconfirmed one goes 7 days later. */
  createdAt: number;
  /** When they confirmed; `null` until then. */
  confirmedAt: number | null;
  /** What they agreed to. */
  consent: ISubscriberConsent;
  /** Since when the address counts as dead; `null` while it does not. */
  quarantinedAt: number | null;
}
