import { cliResultSchemaVersion } from '@stainlex/core';
import { DiagnosticJsonService } from '@stainlex/diagnostics';
import type { IPostmanPushOutcome } from '@stainlex/postman';

import { OutputFormat } from '../enums/output-format.enum.js';
import type { IDiagnosticDisplay } from '../interfaces/i-diagnostic-display.js';
import type { IPostmanPushJsonReport } from '../interfaces/i-postman-push-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { formatCount } from './format-count.function.js';

/**
 * Prints what `postman push` did (F49, design 2 §5.1, §6), through the one reporter that writes to stdout and stderr.
 *
 * @remarks
 * A reporter of its own, like `MonitorRunReporterService`: it writes only through `DiagnosticsReporterService`.
 * It is handed the outcome only, which never holds the API key.
 */
export class PostmanPushReporterService {
  private readonly diagnosticJsonService = new DiagnosticJsonService();

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Prints the change report.
   *
   * @param outcome - what push did.
   * @param format - `--format`: under `json`, {@link IPostmanPushJsonReport} on stdout and the findings (the
   *   `Postman/RequestKept` Warnings) as F4's JSON array on stderr, as `spec --transformed` does; under `pretty`, a line per request
   *   added, changed or removed, a summary line, then a `Postman/RequestKept` Warning per request kept; a create
   *   prints the new UID and how to keep it.
   * @param isDryRun - whether `--dry-run` is on.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportPush(
    outcome: IPostmanPushOutcome,
    format: OutputFormat,
    isDryRun: boolean,
    display: IDiagnosticDisplay,
  ): void {
    if (format === OutputFormat.json) {
      this.diagnosticsReporterService.writeOut(
        `${JSON.stringify(this.toJsonReport(outcome), null, 2)}\n`,
      );
      this.diagnosticsReporterService.writeErr(
        this.diagnosticJsonService.toJson(outcome.diagnostics),
      );
      return;
    }
    const lines =
      outcome.workspaceId === null
        ? this.toUpdateLines(outcome, isDryRun, display)
        : this.toCreateLines(outcome, outcome.workspaceId);
    this.diagnosticsReporterService.writeOut(`${lines.join('\n')}\n`);
  }

  /**
   * The lines of a push to an existing collection.
   *
   * @param outcome - what push did.
   * @param isDryRun - whether `--dry-run` is on.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   * @returns a line per request added, changed or removed, `Collection settings or folders changed.` when the push
   *   changes them, the summary, then the findings; when nothing changed, the up-to-date line then the findings (a kept
   *   request warns even when nothing else changed).
   */
  private toUpdateLines(
    outcome: IPostmanPushOutcome,
    isDryRun: boolean,
    display: IDiagnosticDisplay,
  ): string[] {
    const findings = this.diagnosticsReporterService.renderDiagnostics(
      outcome.diagnostics,
      display,
    );
    if (!outcome.isChanged) {
      return [`${outcome.collectionUid ?? ''} is already up to date.`, ...findings];
    }
    const counts = [
      `${String(outcome.added.length)} added`,
      `${String(outcome.changed.length)} changed`,
      `${String(outcome.removed.length)} removed`,
      `${String(outcome.kept.length)} kept`,
      `${String(outcome.unchangedCount)} unchanged`,
    ].join(', ');
    return [
      ...outcome.added.map((name) => `added ${name}`),
      ...outcome.changed.map((name) => `changed ${name}`),
      ...outcome.removed.map((name) => `removed ${name}`),
      ...(outcome.isCollectionChanged ? ['Collection settings or folders changed.'] : []),
      `${isDryRun ? 'Would push' : 'Pushed'} to ${outcome.collectionUid ?? ''}: ${counts}.`,
      ...findings,
    ];
  }

  /**
   * The lines of a create, or of one `--dry-run` would make.
   *
   * @param outcome - what push did.
   * @param workspaceId - the workspace created in.
   * @returns the new UID and the variable to keep it in; under `--dry-run`, the workspace it would create in.
   */
  private toCreateLines(outcome: IPostmanPushOutcome, workspaceId: string): string[] {
    const requestCount = formatCount(outcome.added.length, 'request');
    if (outcome.created === null) {
      return [`Would create in workspace ${workspaceId} with ${requestCount}.`];
    }
    return [
      `Created ${outcome.created.uid} in workspace ${workspaceId} with ${requestCount}.`,
      `Set POSTMAN_COLLECTION_UID to ${outcome.created.uid} for the next push.`,
    ];
  }

  /**
   * The `push` document.
   *
   * @param outcome - what push did.
   * @returns the change report with the result schema's version, and the created collection's UID.
   */
  private toJsonReport(outcome: IPostmanPushOutcome): IPostmanPushJsonReport {
    return {
      schemaVersion: cliResultSchemaVersion,
      added: [...outcome.added],
      changed: [...outcome.changed],
      removed: [...outcome.removed],
      kept: [...outcome.kept],
      unchangedCount: outcome.unchangedCount,
      created: outcome.created === null ? null : { uid: outcome.created.uid },
    };
  }
}
