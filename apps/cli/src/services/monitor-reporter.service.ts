import type {
  IDenoSetupOutcome,
  IMonitorBundleOutcome,
  IMonitorBundleSummary,
  IMonitorExplanation,
  IMonitorWriteOutcome,
  IRunscopeImportOutcome,
} from '@stainlex/monitor';
import {
  DiagnosticJsonService,
  DiagnosticSeverity,
  type DomainException,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import type { SchemaObject } from 'ajv';

import { OutputFormat } from '../enums/output-format.enum.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { IDiagnosticDisplay } from '../interfaces/i-diagnostic-display.js';

/**
 * Prints what the `monitor` commands that do not run checks found (F48, design §3.4), through the one reporter that
 * writes to stdout and stderr.
 *
 * @remarks
 * A reporter of its own, like `PreviewReporterService`: it writes only through `DiagnosticsReporterService.writeOut`.
 * `monitor run` and `monitor daemon` print through `MonitorRunReporterService`.
 */
export class MonitorReporterService {
  private readonly diagnosticJsonService = new DiagnosticJsonService();

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Prints what a command that writes files did: `monitor init`, `monitor import runscope`, `monitor generate` and
   * `monitor dashboard`.
   *
   * @param outcome - the paths planned and written, and the diagnostics; for `import runscope`, also the report text.
   * @param isDryRun - whether the command ran under `--dry-run`: `pretty` then lists the planned paths as ones it
   *   would write, then prints the import report when the outcome has one, since no file holds it; otherwise it lists
   *   the paths written, so a refused write lists none.
   * @param format - `--format`: a line per path and per diagnostic under `pretty`, the outcome as one JSON document
   *   with its diagnostics in F4's shape under `json`.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportWrite(
    outcome: IMonitorWriteOutcome | IRunscopeImportOutcome,
    format: OutputFormat,
    isDryRun: boolean,
    display: IDiagnosticDisplay,
  ): void {
    if (format === OutputFormat.json) {
      this.writeJson({
        ...outcome,
        diagnostics: this.diagnosticJsonService.toOrderedDiagnostics(outcome.diagnostics),
      });
      return;
    }
    const paths = isDryRun ? outcome.plannedPaths : outcome.writtenPaths;
    const verb = isDryRun ? 'Would write' : 'Wrote';
    const lines = [
      ...paths.map((path) => `${verb} ${path}`),
      ...this.diagnosticsReporterService.renderDiagnostics(outcome.diagnostics, display),
    ];
    this.writeLines(lines);
    if (isDryRun && 'reportText' in outcome) {
      this.diagnosticsReporterService.writeOut(outcome.reportText);
    }
  }

  /**
   * Prints why `monitor import runscope` stopped before it could plan a file: the exception as the diagnostic its code
   * names, in the outcome {@link reportWrite} prints, so `json` stays one document.
   *
   * @param refusal - the exception, whose `code` is a `Monitor/*` diagnostic.
   * @param format - `--format`.
   * @param display - `--debug` and `--verbose`, as for {@link reportWrite}.
   */
  reportImportRefusal(
    refusal: DomainException,
    format: OutputFormat,
    display: IDiagnosticDisplay,
  ): void {
    const diagnostic: IDiagnostic = {
      code: refusal.code,
      severity: DiagnosticSeverity.error,
      message: refusal.message,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
    const outcome: IRunscopeImportOutcome = {
      plannedPaths: [],
      writtenPaths: [],
      diagnostics: [diagnostic],
      isFailing: true,
      reportText: '',
      fidelity: [],
    };
    this.reportWrite(outcome, format, false, display);
  }

  /**
   * Prints what `monitor bundle` did: the paths written and the diagnostics as {@link reportWrite} prints them, then,
   * under `pretty`, one summary line ending in the worst-case number of outbound requests one run can make, and when
   * the bundle has scripts (Lambda only) a line saying their fetches are not bounded and not counted. Under
   * `json` the outcome's `summary` is part of the one document.
   *
   * @param outcome - the write outcome and the bundle's summary (`null` when refused).
   * @param format - `--format`.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportBundle(
    outcome: IMonitorBundleOutcome,
    format: OutputFormat,
    display: IDiagnosticDisplay,
  ): void {
    this.reportWrite(outcome, format, false, display);
    if (format !== OutputFormat.json && outcome.summary !== null) {
      const scriptNote =
        outcome.summary.scripts > 0
          ? ['Script fetches are not bounded and are not included in that count.']
          : [];
      this.writeLines([this.renderBundleSummary(outcome.summary), ...scriptNote]);
    }
  }

  /**
   * Prints a URL `monitor setup` is about to fetch, before it is fetched (P8), so a user sees every host it reaches.
   * The query and fragment are left out (see {@link stripQuery}): in CI the terminal is a saved job log.
   *
   * @param url - the URL, announced by the setup service before anything is sent to it.
   * @param format - `--format`: stdout under `pretty`; stderr under `json`, so stdout stays one JSON document.
   */
  reportSetupFetch(url: string, format: OutputFormat): void {
    const line = `fetching ${this.stripQuery(url)}
`;
    if (format === OutputFormat.json) {
      this.diagnosticsReporterService.writeErr(line);
      return;
    }
    this.diagnosticsReporterService.writeOut(line);
  }

  /**
   * Prints what `monitor setup` did: where Deno and its script libraries are, or that it was already set up, and any
   * refusal.
   *
   * @param outcome - the setup's outcome.
   * @param format - `--format`: lines under `pretty`, the outcome as one JSON document with its diagnostics in F4's
   *   shape under `json`. The JSON's `fetchedUrls` drop each URL's query and fragment, as the announced lines do.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportSetup(outcome: IDenoSetupOutcome, format: OutputFormat, display: IDiagnosticDisplay): void {
    if (format === OutputFormat.json) {
      this.writeJson({
        ...outcome,
        fetchedUrls: outcome.fetchedUrls.map((url) => this.stripQuery(url)),
        diagnostics: this.diagnosticJsonService.toOrderedDiagnostics(outcome.diagnostics),
      });
      return;
    }
    const diagnosticLines = this.diagnosticsReporterService.renderDiagnostics(
      outcome.diagnostics,
      display,
    );
    if (outcome.diagnostics.length > 0 || outcome.denoPath === null) {
      this.writeLines(diagnosticLines);
      return;
    }
    if (outcome.isAlreadySetUp) {
      this.writeLines([`already set up at ${outcome.denoPath}`]);
      return;
    }
    this.writeLines([
      `Deno: ${outcome.denoPath}`,
      ...(outcome.denoDirectory === null ? [] : [`Script libraries: ${outcome.denoDirectory}`]),
    ]);
  }

  /**
   * Prints a check-file or run-report schema, indented, on stdout.
   *
   * @param schema - the schema.
   */
  reportSchema(schema: SchemaObject): void {
    this.writeJson(schema);
  }

  /**
   * Prints why each failed check failed and what to run next.
   *
   * @param explanation - one entry per failed check, and one per failed delivery.
   * @param format - `--format`: lines under `pretty`, the explanation as one JSON document under `json`.
   */
  reportExplanation(explanation: IMonitorExplanation, format: OutputFormat): void {
    if (format === OutputFormat.json) {
      this.writeJson(explanation);
      return;
    }
    this.writeLines([
      ...explanation.checks.flatMap((check) => [
        `${check.check}: ${check.failureClass}, ${check.summary}`,
        ...check.evidence.map((line) => `  ${line}`),
        `  next: ${check.nextCommand}`,
      ]),
      ...explanation.failedDeliveries.map(
        (delivery) =>
          `delivery ${delivery.channel} (${delivery.kind}, ${delivery.event}): ${delivery.status} after ${delivery.attempts} attempts, ${delivery.reason ?? 'not delivered'}`,
      ),
    ]);
  }

  /**
   * One line summing up a bundle (M16 design §6 step 7).
   *
   * @param summary - what the bundle holds.
   * @returns such as `Bundled 2 checks (5 steps, 1 script, 4 validators) for aws-lambda: 3 files, 199.3 MiB unzipped;
   *   one run makes at most 12 outbound requests.`
   */
  private renderBundleSummary(summary: IMonitorBundleSummary): string {
    const size = (summary.unzippedBytes / (1024 * 1024)).toFixed(1);
    const count = (value: number, noun: string): string =>
      `${value} ${noun}${value === 1 ? '' : 's'}`;
    return `Bundled ${count(summary.checks, 'check')} (${count(summary.steps, 'step')}, ${count(summary.scripts, 'script')}, ${count(summary.validators, 'validator')}) for ${summary.target}: ${count(summary.files, 'file')}, ${size} MiB unzipped; one run makes at most ${count(summary.worstCaseRequests, 'outbound request')}.`;
  }

  /**
   * Drops a URL's query and fragment, which hold a signed redirect's token: host and path still identify the
   * destination, and the token never reaches a job log, a file or a JSON document.
   */
  private stripQuery(url: string): string {
    const { origin, pathname } = new URL(url);
    return `${origin}${pathname}`;
  }

  /**
   * Writes lines on stdout, each ending in a line feed; nothing when there are none.
   */
  private writeLines(lines: readonly string[]): void {
    if (lines.length > 0) {
      this.diagnosticsReporterService.writeOut(`${lines.join('\n')}\n`);
    }
  }

  /**
   * Writes one JSON document on stdout: two-space indented, ending in a line feed.
   */
  private writeJson(
    document: IMonitorWriteOutcome | IMonitorExplanation | IDenoSetupOutcome | SchemaObject,
  ): void {
    this.diagnosticsReporterService.writeOut(`${JSON.stringify(document, null, 2)}\n`);
  }
}
