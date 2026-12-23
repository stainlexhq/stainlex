/**
 * Why a `use` step cannot be expanded (F48, 2026-12-12): the check it names does not exist, the uses run in a
 * cycle, or a condition block uses a check that holds a block of its own (M17).
 */
export interface ICheckUseProblem {
  /** The check names from the check being expanded to the one that failed, such as `a`, `b`, `a` for a cycle. */
  chain: string[];
  /** `true` for a cycle (`Monitor/UsedCheckCycle`), `false` for an unknown check (`Monitor/UsedCheckUnknown`). */
  isCycle: boolean;
  /**
   * `true` when the use sits inside a condition block and the check it names holds a block of its own: an `if`
   * inside an `if` (`Monitor/CheckFileInvalid`, M17 design 2 §8.3).
   */
  isNestedCondition: boolean;
}
