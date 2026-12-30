import type { IDowntimeWindow } from './i-downtime-window.js';

/** Another downtime that is planned for one of the same components at the same time (F50, design part 2 §8.1). */
export interface IDowntimeOverlap extends IDowntimeWindow {
  /** Its public id. */
  id: string;
  /** Its title. */
  name: string;
  /** The components both are about, in the order of their ids. */
  componentIds: string[];
}
