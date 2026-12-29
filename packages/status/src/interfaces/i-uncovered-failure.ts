import type { IDraftComponent } from './i-draft-facts.js';

/** A failure that nothing explains and nobody knows of yet (F50, design part 2 §6.4). */
export interface IUncoveredFailure {
  /** The component. */
  component: IDraftComponent;
  /** When it began: its first failure, or the end of the last thing that covered it, if that is later. */
  startMs: number;
}
