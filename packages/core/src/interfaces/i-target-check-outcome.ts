/**
 * How a prepared target's checks ended.
 */
export interface ITargetCheckOutcome {
  /**
   * Whether the target may be written: every step that ran passed, or its checks were not run
   * (`uncheckedReason`).
   */
  passed: boolean;
  /**
   * Why its declared checks were not run although it is written, such as `uv was not found`, with
   * a Warning raised; `null` when they ran or it declares none.
   */
  uncheckedReason: string | null;
}
