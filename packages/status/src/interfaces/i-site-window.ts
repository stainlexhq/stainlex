import type { ISiteDays } from './i-site-days.js';

/** The 90 days a model is made for (F50, design part 2 §8.4). */
export interface ISiteWindow extends ISiteDays {
  /** The instant the first day begins in the page's time zone. */
  startMs: number;
}
