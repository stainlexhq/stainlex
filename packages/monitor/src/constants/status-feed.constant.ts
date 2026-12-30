import { StatusFeedState } from '../enums/status-feed-state.enum.js';

/** The feed format this version writes, and the only one it reads (F50, appendix 2 §G). */
export const statusFeedSchemaVersion = 1;

/** The letter one run of a check has in the feed's `recent`, by how it ended (F50, appendix 2 §G). */
export const statusFeedLetters: Readonly<Record<StatusFeedState, string>> = {
  [StatusFeedState.passing]: 'p',
  [StatusFeedState.failing]: 'f',
  [StatusFeedState.slow]: 's',
  [StatusFeedState.skipped]: 'k',
  [StatusFeedState.notRun]: 'n',
};

/** How many of a check's newest runs the feed holds a letter for. */
export const statusFeedRecentKept = 10;

/** The most host names the feed lists. */
export const statusFeedHostsKept = 50;
