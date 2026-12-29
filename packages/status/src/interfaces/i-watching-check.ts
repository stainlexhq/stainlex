import type { ComponentStatus } from '../enums/component-status.enum.js';

/** A check that watches a component (F50, design part 2 §6.3, table `componentCheck`). */
export interface IWatchingCheck {
  /** The check's name in the monitor. */
  checkName: string;
  /** The status its failure means; `null` when that follows from how many checks fail, and how. */
  fixedStatus: ComponentStatus | null;
}
