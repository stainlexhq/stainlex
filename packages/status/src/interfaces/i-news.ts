import type { IStatusFeedCheck } from '@stainlex/monitor';

/** When a feed or a check last said something, and by when it should say something again. */
export interface INews extends Pick<IStatusFeedCheck, 'intervalMs'> {
  /** When the news is from, in milliseconds since 1970. */
  atMs: number;
  /** By when there should be more, as the monitor says; `undefined` in an older feed. */
  nextRunBy: string | undefined;
}
