import type { SubscriberChannel, SubscriberState } from '@stainlex/status';

/**
 * A subscriber as the API gives them: `Subscriber` of the [REST API reference](https://developer.statuspage.io/) (version
 * 1.0.0, retrieved 2026-12-30), and `state` and `whole_page`, which it lacks.
 *
 * @remarks
 * Personal data: only a key with the scope `admin` gets it. The reference marks no key as one that can be `null`. That those
 * are `null` which do not belong to the channel is UNCONFIRMED.
 */
export interface IApiSubscriber {
  /** Their id. */
  id: string;
  /** Always `false`: we never write to anybody about a change of their subscription, but whoever is new is asked to confirm. */
  skip_confirmation_notification: false;
  /** How they are told. */
  mode: SubscriberChannel;
  /** The address of an email subscriber. */
  email: string | null;
  /** The address of a webhook subscriber. */
  endpoint: string | null;
  /** The number of somebody who gets text messages. */
  phone_number: string | null;
  /** Not kept apart from the number, so it is always `null`. */
  phone_country: null;
  /** The number as it is kept. */
  display_phone_number: string | null;
  /** The address of a Slack subscriber is not kept yet, so it is always `null`. */
  obfuscated_channel_name: null;
  /** The same for their workspace. */
  workspace_name: null;
  /** Since when their address refuses our messages, in ISO 8601. */
  quarantined_at: string | null;
  /** When somebody whose address refuses our messages is deleted. */
  purge_at: string | null;
  /**
   * The ids of the components they chose; none for somebody who gets everything, and when nothing is left of the choice. The reference calls it a string, but its
   * example is a list of ids.
   */
  components: readonly string[];
  /** Whether they get everything. Without it a script would take a choice that is gone for the whole page. */
  whole_page: boolean;
  /** There are no pages with a sign-in yet, so it is always `null`. */
  page_access_user_id: null;
  /** When they asked. */
  created_at: string;
  /** Where the subscription stands. Statuspage has only the filter of the same name. */
  state: SubscriberState;
}

/** How many subscribers there are of each kind: `SubscriberCountByType` of the same reference. */
export interface IApiSubscriberCount {
  /** Those who get emails. */
  email: number;
  /** Those who get text messages. */
  sms: number;
  /** Those who get a call to an address of their own. */
  webhook: number;
  /** A kind that only Statuspage has: always 0. */
  integration_partner: number;
  /** Those in Slack. */
  slack: number;
  /** Those in Microsoft Teams. */
  teams: number;
}
