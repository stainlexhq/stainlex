import type { TickPartOutcome } from '../enums/tick-part-outcome.enum.js';

/** A part of the tick that has done its work. */
export interface IEndedPart {
  /** How it ended. */
  outcome: TickPartOutcome;
  /** Ends when the team was told, if there is anything to tell; it never rejects. */
  telling: Promise<void>;
}
