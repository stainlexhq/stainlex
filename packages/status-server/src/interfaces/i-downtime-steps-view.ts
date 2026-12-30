import type { IDowntimeTold } from './i-downtime-telling.js';

/** What the panel with the steps of a downtime shows (F50, look guide §6, `.steps`). */
export interface IDowntimeStepsView {
  /** When it starts, in the person's time; empty while the window cannot be read. */
  start: string;
  /** When it ends. */
  end: string;
  /** When the team is told before; empty when it is not, or that time has passed. */
  team: string;
  /** One hour before the start; empty while the window cannot be read. */
  before: string;
  /** Who is told when. */
  told: IDowntimeTold;
  /** Whether it starts by itself. */
  isStarting: boolean;
  /** Whether it ends by itself. */
  isEnding: boolean;
  /** Whether its components go back to working at the end. */
  isReleasing: boolean;
  /** Whose time it is, such as `London time`. */
  zoneText: string;
  /** Whether it is not on the page yet. */
  isNew: boolean;
}
