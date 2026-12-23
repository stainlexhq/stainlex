import { cliResultSchemaVersion, DiffReportService, type IPreviewOutcome } from '@stainlex/core';
import { DiagnosticJsonService, type IDiagnostic } from '@stainlex/diagnostics';

import { OutputFormat } from '../enums/output-format.enum.js';
import type { IPreviewJsonReport } from '../interfaces/i-preview-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Prints what `preview` found (F40, F42), through the one reporter that writes to stdout and stderr.
 *
 * @remarks
 * A reporter of its own, not a method of `DiagnosticsReporterService`, which is at the file-length
 * cap. It writes only through that reporter's `writeOut`, and the diff's lines are that reporter's
 * `reportDiff`, so `preview` and `diff` print a change the same way.
 */
export class PreviewReporterService {
  private readonly diffReportService = new DiffReportService(new DiagnosticJsonService());

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Prints the base, the findings the change introduced and fixed, then the diff.
   *
   * @param outcome - the diff, the delta and the verdict.
   * @param format - `--format`: lines under `pretty`, {@link IPreviewJsonReport} under `json`
   *   (indented) and `jsonl` (one line per run, for `--watch`).
   * @param isDetailShown - `--debug`: print each diagnostic's `detail` under its message.
   */
  reportPreview(outcome: IPreviewOutcome, format: OutputFormat, isDetailShown: boolean): void {
    const reporter = this.diagnosticsReporterService;
    if (format !== OutputFormat.pretty) {
      const report = this.toJsonReport(outcome);
      reporter.writeOut(
        format === OutputFormat.json
          ? `${JSON.stringify(report, null, 2)}\n`
          : `${JSON.stringify(report)}\n`,
      );
      return;
    }
    const { introduced, fixed } = outcome.delta;
    reporter.writeOut(
      `${[
        `Previewing the working tree against ${outcome.diff.base}.`,
        ...this.renderDelta('introduced', introduced, isDetailShown),
        ...this.renderDelta('fixed', fixed, isDetailShown),
      ].join('\n')}\n`,
    );
    reporter.reportDiff({ ...outcome.diff, isFailing: outcome.isFailing }, format, isDetailShown);
  }

  /**
   * The preview document.
   *
   * @returns the verdict, the delta and F41's own document.
   */
  private toJsonReport(outcome: IPreviewOutcome): IPreviewJsonReport {
    return {
      schemaVersion: cliResultSchemaVersion,
      isFailing: outcome.isFailing,
      base: outcome.diff.base,
      diagnostics: outcome.delta,
      breaking: this.diffReportService.toJsonReport(outcome.diff),
    };
  }

  /**
   * One heading and a line per finding.
   *
   * @param label - `introduced` or `fixed`.
   * @param findings - the findings, already in F4's key order.
   * @param isDetailShown - `--debug`: print each diagnostic's `detail` under its message.
   * @returns the heading with the count, then each finding as the diagnostics reporter renders it.
   */
  private renderDelta(
    label: string,
    findings: readonly IDiagnostic[],
    isDetailShown: boolean,
  ): string[] {
    return [
      `Diagnostics ${label} (${String(findings.length)}):`,
      ...findings.map(
        (finding) =>
          `  ${this.diagnosticsReporterService.renderDiagnostic(finding, isDetailShown)}`,
      ),
    ];
  }
}
