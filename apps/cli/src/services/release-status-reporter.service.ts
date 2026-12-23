import { cliResultSchemaVersion, type IReleaseStatusOutcome } from '@stainlex/core';
import type { DiagnosticJsonService } from '@stainlex/diagnostics';

import { OutputFormat } from '../enums/output-format.enum.js';
import type { IReleaseStatusJsonReport } from '../interfaces/i-release-status-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Prints what `release status` found (F38, F42), through the one reporter that writes to stdout and
 * stderr.
 *
 * @remarks
 * A reporter of its own, not a method of `DiagnosticsReporterService`, which is at the file-length
 * cap. It writes only through that reporter's `writeOut` and `writeErr`.
 */
export class ReleaseStatusReporterService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param diagnosticJsonService - puts each finding's keys in the fixed JSON order.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly diagnosticJsonService: DiagnosticJsonService,
  ) {}

  /**
   * Prints the versions, the maturity position and the changelog preview, with the findings behind
   * the position on stderr under `pretty`.
   *
   * @param outcome - the versions, the preview, the maturity position and its findings.
   * @param format - `--format`: lines under `pretty`, {@link IReleaseStatusJsonReport} under `json`.
   * @param isDetailShown - `--debug`: print each diagnostic's `detail` under its message.
   */
  reportReleaseStatus(
    outcome: IReleaseStatusOutcome,
    format: OutputFormat,
    isDetailShown: boolean,
  ): void {
    const reporter = this.diagnosticsReporterService;
    if (format === OutputFormat.json) {
      const report: IReleaseStatusJsonReport = {
        schemaVersion: cliResultSchemaVersion,
        isFailing: outcome.isFailing,
        currentVersion: outcome.currentVersion,
        nextVersion: outcome.nextVersion,
        changelogPreview: outcome.changelogPreview,
        maturity: outcome.maturity,
        diagnostics: this.diagnosticJsonService.toOrderedDiagnostics(outcome.diagnostics),
      };
      reporter.writeOut(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }
    const { rung, errorCount, warningCount, noteCount } = outcome.maturity;
    const lines = [
      `Current version: ${outcome.currentVersion ?? 'none (no release yet)'}`,
      `Next version: ${outcome.nextVersion ?? 'none (no commit would change the changelog)'}`,
      `Maturity: ${rung} (${String(errorCount)} error(s), ${String(warningCount)} warning(s), ${String(noteCount)} note(s))`,
      ...(outcome.changelogPreview === null
        ? []
        : ['', 'Changelog preview:', outcome.changelogPreview]),
    ];
    reporter.writeOut(`${lines.join('\n')}\n`);
    if (outcome.diagnostics.length > 0) {
      const findings = outcome.diagnostics.map((diagnostic) =>
        reporter.renderDiagnostic(diagnostic, isDetailShown),
      );
      reporter.writeErr(`${findings.join('\n')}\n`);
    }
  }
}
