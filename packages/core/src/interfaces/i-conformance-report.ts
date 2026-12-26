import type { ContractRow, IScenarioResult } from '@stainlex/conformance';

/**
 * How one conformance run against one target ended (F20).
 */
export interface IConformanceReport {
  /** The target that was run. */
  target: string;
  /**
   * The runtime the drivers ran on, as `<name> <--version output>` such as `bun 1.2.19`, or `null`
   * when no `--runtime` was given and they ran on the Node that runs stainlex.
   */
  runtime: string | null;
  /** One result per selected scenario, run or excepted, in the scenarios' path order. */
  results: IScenarioResult[];
  /**
   * The audited contract rows with no passing scenario, in `ContractRow` order (MB-14). Always
   * empty on a run filtered by `--scenario`, which is not audited.
   */
  uncoveredRows: ContractRow[];
  /**
   * The audited contract rows whose every scenario is excepted for the target (`notApplicable` or
   * `notWritten`), in `ContractRow` order (M5 task 401). They are not uncovered and do not fail the
   * run; the lane proof lists them. Always empty on a run filtered by `--scenario`,
   * and on one that covers no row, whose rows are all uncovered.
   */
  exceptedRows: ContractRow[];
  /** Whether any result is `fail`, or any row is uncovered. */
  isFailing: boolean;
}
