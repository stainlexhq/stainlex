import type { IStatusFeedCheck } from '@stainlex/monitor';

/** What the feed of one location says of a check. */
export interface ILocatedCheck {
  /** The location. */
  location: string;
  /** The check there. */
  check: IStatusFeedCheck;
}
