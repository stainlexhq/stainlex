/**
 * How one target's checks ended (F35, H-17 (a)).
 *
 * @remarks
 * `notChecked` is a target whose check toolchain is not on the machine: its SDK is still written,
 * after one `Toolchain/NotFound` Warning, so the build summary does not say its checks passed.
 */
export enum TargetCheckOutcome {
  passed = 'passed',
  failed = 'failed',
  notChecked = 'notChecked',
}
