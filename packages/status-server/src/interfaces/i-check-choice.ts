import type { IComponentCheck } from '@stainlex/status';

import type { ICheckStanding } from './i-check-standing.js';

/** A check of the monitor as a component's screen offers it (F50, design part 2 §6.3). */
export interface ICheckChoice {
  /** Its name. */
  checkName: string;
  /** How it stands now. */
  standing: ICheckStanding;
  /** Every component it watches. */
  watched: readonly IComponentCheck[];
}
