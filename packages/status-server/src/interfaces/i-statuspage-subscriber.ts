/**
 * A subscriber: `Subscriber` of the [REST API reference](https://developer.statuspage.io/) (version 1.0.0, retrieved
 * 2026-12-30).
 *
 * @remarks
 * A trial page showed only whole-page email subscribers who had not confirmed, and one who had left (raw 18 §6). What is
 * optional here was not seen, so its shape is UNCONFIRMED. No answer says the state: that is the list the row came from.
 */
export interface IStatuspageSubscriber {
  id: string;
  /** The channel: `email`, `sms`, `webhook`, `slack`, `teams` or `integration_partner`. */
  mode: string;
  skip_confirmation_notification: boolean;
  /** The address; of a webhook, that of whoever looks after it. */
  email?: string | null;
  endpoint?: string | null;
  phone_number?: string | null;
  phone_country?: string | null;
  display_phone_number?: string | null;
  obfuscated_channel_name?: string | null;
  workspace_name?: string | null;
  quarantined_at: string | null;
  purge_at: string | null;
  /** The ids of the components they chose. The reference calls it a text. Whoever chose the whole page lacks the field (raw 18 §5). */
  components?: string[] | null;
  created_at: string;
}

/** How many subscribers of one channel there are, by state. */
export interface IStatuspageSubscriberCount {
  active: number;
  unconfirmed: number;
  quarantined: number;
  total: number;
}

/** How many subscribers there are, by channel (`SubscriberCountByTypeAndState`). Whoever follows one incident is not counted. */
export type StatuspageSubscriberCounts = Record<string, IStatuspageSubscriberCount>;
