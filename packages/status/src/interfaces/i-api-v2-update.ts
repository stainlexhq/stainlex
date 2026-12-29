import type { IApiV2AffectedComponent } from './i-api-v2-affected-component.js';
import type { ApiV2EventStatus } from './i-api-v2-event.js';

/** One update of an incident or a maintenance in the `/api/v2` files, with Statuspage's keys (F50, raw 15 §9.2). */
export interface IApiV2Update {
  /** Its id. */
  id: string;
  /** The state the event had with it. */
  status: ApiV2EventStatus;
  /** Its text, in Markdown as the team wrote it. */
  body: string;
  /** The event it belongs to. */
  incident_id: string;
  /** When it was written. */
  created_at: string;
  /** When its text was last corrected, else when it was written. */
  updated_at: string;
  /** The time the page shows for it. */
  display_at: string;
  /** What it changed about components; `null` when nothing. */
  affected_components: IApiV2AffectedComponent[] | null;
  /**
   * Whether people were told of it: the public model does not have it. UNCONFIRMED: that a reader takes `null` here, where
   * Statuspage has a value.
   */
  deliver_notifications: null;
  /** A text for Twitter, which we do not have. */
  custom_tweet: null;
  /** The id of the tweet, which we do not have. */
  tweet_id: null;
}
