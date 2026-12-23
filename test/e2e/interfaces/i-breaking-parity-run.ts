import type { IDiffJsonReport } from '../../../packages/core/src/index.js';

/** One `stainlex diff` run of a breaking-parity case: how it ended and its parsed result. */
export interface IBreakingParityRun {
  /** The CLI's exit code. */
  readonly exitCode: number | null;
  /** The `--format json` result. */
  readonly report: IDiffJsonReport;
}
