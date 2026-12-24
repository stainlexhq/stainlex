import { cliResultSchemaVersion } from '@stainlex/core';
import { DiagnosticJsonService } from '@stainlex/diagnostics';
import type { IPostmanGenerateOutcome } from '@stainlex/postman';

import { OutputFormat } from '../enums/output-format.enum.js';
import type { IDiagnosticDisplay } from '../interfaces/i-diagnostic-display.js';
import type { IPostmanGenerateJsonReport } from '../interfaces/i-postman-generate-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { formatCount } from './format-count.function.js';

/**
 * Prints what `postman generate` did (F49), through the one reporter that writes to stdout and stderr.
 *
 * @remarks
 * A reporter of its own, like `MonitorReporterService`: it writes only through `DiagnosticsReporterService.writeOut`.
 */
export class PostmanReporterService {
  private readonly diagnosticJsonService = new DiagnosticJsonService();

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Prints the files, the counts and the findings.
   *
   * @param outcome - what `generate` did.
   * @param format - `--format`: under `pretty`, a line per file (`Wrote`, or `Would write` under `--dry-run`), one
   *   summary line with the request and folder counts and the endpoints not in the SDK, then a line per finding; a run
   *   that stopped before the SDK model prints only its findings. Under `json`, {@link IPostmanGenerateJsonReport}.
   * @param isDryRun - whether `--dry-run` is on.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportGenerate(
    outcome: IPostmanGenerateOutcome,
    format: OutputFormat,
    isDryRun: boolean,
    display: IDiagnosticDisplay,
  ): void {
    const reporter = this.diagnosticsReporterService;
    if (format === OutputFormat.json) {
      reporter.writeOut(`${JSON.stringify(this.toJsonReport(outcome), null, 2)}\n`);
      return;
    }
    const verb = isDryRun ? 'Would write' : 'Wrote';
    const summary = outcome.isFailing
      ? []
      : [
          `${formatCount(outcome.requestCount, 'request')} in ${formatCount(outcome.folderCount, 'folder')}; ${formatCount(outcome.endpointsNotInSdk, 'endpoint')} not in the SDK.`,
        ];
    const lines = [
      ...outcome.files.map((path) => `${verb} ${path}`),
      ...summary,
      ...reporter.renderDiagnostics(outcome.diagnostics, display),
    ];
    if (lines.length > 0) {
      reporter.writeOut(`${lines.join('\n')}\n`);
    }
  }

  /**
   * The `generate` document.
   *
   * @param outcome - what `generate` did.
   * @returns the outcome with the result schema's version, and its diagnostics in F4's key order.
   */
  private toJsonReport(outcome: IPostmanGenerateOutcome): IPostmanGenerateJsonReport {
    return {
      schemaVersion: cliResultSchemaVersion,
      isFailing: outcome.isFailing,
      files: [...outcome.files],
      requestCount: outcome.requestCount,
      folderCount: outcome.folderCount,
      endpointsNotInSdk: outcome.endpointsNotInSdk,
      diagnostics: this.diagnosticJsonService.toOrderedDiagnostics(outcome.diagnostics),
    };
  }
}
