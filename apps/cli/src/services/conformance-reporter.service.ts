import {
  auditedContractRows,
  cliResultSchemaVersion,
  coveringScenarioOutcomes,
  type IConformanceReport,
  type IScenarioResult,
  ScenarioOutcomeKind,
} from '@stainlex/core';

import { scenarioVerdicts } from '../constants/scenario-verdict.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { IConformanceJsonReport } from '../interfaces/i-conformance-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Prints a `stainlex conformance` report on stdout: one `PASS` or `FAIL <row>/<id>` line per
 * scenario, each failure indented below it, one `UNCOVERED <row>` line per uncovered row and a
 * summary under `pretty`, and {@link IConformanceJsonReport} under `json`.
 */
export class ConformanceReporterService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Prints a finished `stainlex conformance` run on stdout (MB-14).
   *
   * @param report - its results and its uncovered rows.
   * @param format - `--format`.
   * @param exitCode - the exit code the run ends with; the JSON result's `isFailing` is whether it
   *   is `1`.
   * @remarks
   * The pretty summary is `N passed, M failed; rows covered k/12`, where `k` counts the audited
   * rows with a passing result in this run. The `UNCOVERED <row>` lines, which name the rows an
   * unfiltered run fails on, are not pinned by the plan (unconfirmed form).
   */
  reportConformance(report: IConformanceReport, format: OutputFormat, exitCode: ExitCode): void {
    if (format === OutputFormat.json) {
      const jsonReport: IConformanceJsonReport = {
        schemaVersion: cliResultSchemaVersion,
        target: report.target,
        runtime: report.runtime,
        results: report.results.map(({ id, fixture, row, outcome, failures }) => ({
          id,
          fixture,
          row,
          outcome,
          failures,
        })),
        uncoveredRows: report.uncoveredRows,
        exceptedRows: report.exceptedRows,
        isFailing: exitCode === ExitCode.failed,
      };
      this.diagnosticsReporterService.writeOut(`${JSON.stringify(jsonReport, null, 2)}
`);
      return;
    }
    const lines = [
      ...(report.runtime === null ? [] : [`runtime ${report.runtime}`]),
      ...report.results.flatMap((result) => this.renderScenarioResult(result)),
      ...report.uncoveredRows.map((row) => `UNCOVERED ${row}`),
      ...report.exceptedRows.map((row) => `EXCEPTED ${row}`),
      this.renderConformanceSummary(report.results),
    ];
    this.diagnosticsReporterService.writeOut(`${lines.join('\n')}\n`);
  }

  /**
   * One scenario's verdict line, such as `PASS` or `FAIL <row>/<id>` (`scenarioVerdicts`), with
   * `(re-run N after an event-loop stall)` when it was re-run, then each failure indented below it.
   */
  private renderScenarioResult(result: IScenarioResult): string[] {
    const verdict = scenarioVerdicts[result.outcome];
    const rerun =
      result.rerunCount === undefined
        ? ''
        : ` (re-run ${result.rerunCount} after an event-loop stall)`;
    return [
      `${verdict} ${result.row}/${result.id}${rerun}`,
      ...result.failures.map((failure) => `  ${failure.replaceAll('\n', '\n  ')}`),
    ];
  }

  /**
   * `N passed, M failed; rows covered k/12`, where a `divergence` counts as passed and `k` counts the
   * audited rows with a passing result; `, E excepted` follows `M failed` only when a result is
   * `notApplicable` or `notWritten`.
   */
  private renderConformanceSummary(results: readonly IScenarioResult[]): string {
    const passedResults = results.filter(({ outcome }) => coveringScenarioOutcomes.has(outcome));
    const coveredRows = new Set(passedResults.map(({ row }) => row));
    const coveredCount = auditedContractRows.filter((row) => coveredRows.has(row)).length;
    const failedCount = results.filter(
      ({ outcome }) => outcome === ScenarioOutcomeKind.fail,
    ).length;
    const exceptedCount = results.length - passedResults.length - failedCount;
    const excepted = exceptedCount === 0 ? '' : `, ${exceptedCount} excepted`;
    return `${passedResults.length} passed, ${failedCount} failed${excepted}; rows covered ${coveredCount}/${auditedContractRows.length}`;
  }
}
