import type { IPublishOutcome } from './i-publish-outcome.js';

/** How one round of a publishing pass ended (F50, design part 1 §5.1). */
export interface IPublishRoundOutcome extends IPublishOutcome {
  /** Whether the pass is over; if not, somebody else wrote meanwhile, and it starts again. */
  isSettled: boolean;
}
