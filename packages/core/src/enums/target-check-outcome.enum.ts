/**
 * How one target's checks ended (F35, H-17 (a)).
 *
 * @remarks
 * `notChecked` is a target whose check toolchain is not on the machine, or whose check environment
 * could not be installed online (M18 task 1350): its SDK is still written, after one
 * `Toolchain/NotFound` or `Toolchain/EnvironmentUnavailable` Warning, so the build summary does not
 * say its checks passed. A check environment that `--offline` finds cold is `failed`.
 */
export enum TargetCheckOutcome {
  passed = 'passed',
  failed = 'failed',
  notChecked = 'notChecked',
}
