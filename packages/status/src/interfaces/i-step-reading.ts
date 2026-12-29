import type { IDowntimeStanding, IDueStep } from './i-downtime-standing.js';

/** What the clock would do with a downtime now, for its screen (F50, design part 2 §8.2). */
export interface IStepReading {
  /** How the downtime stands; `null` when it is not there. */
  standing: IDowntimeStanding | null;
  /** The step that is due; `null` for none. */
  due: IDueStep | null;
  /** Whether that step waits until changes made without the admin are taken in. */
  isWaiting: boolean;
}
