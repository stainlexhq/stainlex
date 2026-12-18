import type { ComparisonOperator } from '../enums/comparison-operator.enum.js';

/**
 * The `if` of a condition step (F48, M17 design 2 §8.3, appendix §A.5): `left` compared with `right` by `is`, the
 * assertion operators with their rules, so a condition and an assertion with the same operator always agree.
 */
export interface IMonitorConditionConfig {
  /** The value compared, a template resolved when the block is reached. */
  left: string;
  /** The comparison. */
  is: ComparisonOperator;
  /** The value compared with, a string templated first; absent for `empty`, `notEmpty`, `isNull` and `isNumber`. */
  right?: string | number | boolean | null;
}
