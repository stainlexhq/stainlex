import type { IDowntimeListEntry } from '@stainlex/status';

import type { IDueAct } from './i-due-act.js';

/** A downtime with what follows from its passed time. */
export interface IDueDowntime {
  /** The downtime. */
  downtime: IDowntimeListEntry;
  /** What follows; `null` while no planned time has passed. */
  due: IDueAct | null;
}
