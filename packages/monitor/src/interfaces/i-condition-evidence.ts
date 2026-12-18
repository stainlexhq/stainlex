import type { ComparisonOperator } from '../enums/comparison-operator.enum.js';

/**
 * How a condition step's `if` was decided in one attempt (F48, M17 appendix §A.5): the step result's `condition`.
 */
export interface IConditionEvidence {
  /** `left` as resolved, redacted. */
  left: string;
  /**
   * `right` as resolved, redacted: a string as it resolved, a number, boolean or `null` as its JSON text; `null` when
   * the operator takes no `right`.
   */
  right: string | null;
  /** The comparison. */
  is: ComparisonOperator;
  /** Whether the comparison held, so the block's steps ran. */
  isMet: boolean;
}
