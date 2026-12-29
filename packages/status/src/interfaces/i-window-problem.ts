import type { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import type { IWindowFieldProblem } from './i-window-field-problem.js';

/** A typed window that cannot be read (F50, look guide §8.1). */
export interface IWindowProblem {
  /** Says which outcome this is. */
  readonly outcome: TypedWindowOutcome.problem;
  /** Every field that is wrong, at least one, so that a person corrects them in one go. */
  readonly problems: readonly IWindowFieldProblem[];
}
