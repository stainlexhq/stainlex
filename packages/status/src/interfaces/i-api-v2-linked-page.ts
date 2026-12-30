import type { ComponentStatus } from '../enums/component-status.enum.js';

/** What a linked page says about itself: Statuspage's words where it has one, and two of ours. */
export type ApiV2LinkedStatus = `${ComponentStatus}` | 'open_incident' | 'unknown';

/** A status page that this one lists, in `summary.json` (F50, hub design H3.3). Statuspage has no such key. */
export interface IApiV2LinkedPage {
  /** Its id. */
  id: string;
  /** The team's name for it. */
  name: string;
  /** The word above it; `null` without one. */
  group: string | null;
  /** Its address. */
  url: string;
  /** Its state; `null` for a link without a state. */
  status: ApiV2LinkedStatus | null;
  /** Since when; for `unknown` the last time it was read; `null` when that is not known. */
  since: string | null;
}
