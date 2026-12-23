import type { IJsonObject } from '@stainlex/config';
import {
  auditedContractRows,
  cliResultSchemaVersion,
  coveringScenarioOutcomes,
  type DiffReportService,
  type IAdoptOutcome,
  type IBuildOutcome,
  type IConformanceReport,
  type IInitOutcome,
  type IDiffOutcome,
  type IScenarioResult,
  type ISpecOutcome,
  type IWorkspaceStatus,
  type IWrittenTarget,
  ScenarioOutcomeKind,
} from '@stainlex/core';
import {
  DomainException,
  type DiagnosticJsonService,
  type IConfigLocation,
  type IDiagnostic,
  type ISpecLocation,
} from '@stainlex/diagnostics';
import type { SchemaObject } from 'ajv';
import { CommanderError } from 'commander';
import { stringify } from 'yaml';

import { scenarioVerdicts } from '../constants/scenario-verdict.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { IConformanceJsonReport } from '../interfaces/i-conformance-json-report.js';
import type { IJsonReport } from '../interfaces/i-json-report.js';
import type { IWorkspaceStatusReport } from '../interfaces/i-workspace-status-report.js';

/**
 * The CLI's only writer to stdout and stderr (conventions §3, P6).
 *
 * @remarks
 * - `--format json` prints one JSON document on stdout and nothing on stderr: the diagnostics in
 *   F4's shape, the targets written and not written, and the deliberate failure that ended the run,
 *   if any ({@link IJsonReport}), so a CI step can parse every finished run.
 * - `--format jsonl` (`lint --watch` only) prints the same document as `json`, compact, as one
 *   line per run, so each flushed line parses on its own; faults still go to stderr.
 * - `--format pretty` prints each diagnostic, a line per target and a summary on stdout, and a
 *   deliberate failure that ended the run on stderr.
 * - `spec --transformed` prints the document on stdout, YAML under `pretty` and JSON under `json`,
 *   and its diagnostics on stderr: each one under `pretty`, F4's JSON array under `json`.
 * - `conformance` prints one `PASS` or `FAIL <row>/<id>` line per scenario, each failure indented
 *   below it, one `UNCOVERED <row>` line per uncovered row and a summary under `pretty`, and
 *   {@link IConformanceJsonReport} under `json`, all on stdout.
 * - `schema` prints a JSON schema on stdout.
 * - `workspace init` and `workspace status` print the workspace on stdout: a line per field under
 *   `pretty`, {@link IWorkspaceStatusReport} under `json`.
 * - A run that never produced an outcome (a usage error, an internal fault) is reported on stderr,
 *   in either format.
 * - A diagnostic's `detail` (its owner, phase and evidence, design v1 §5.2) is printed under its
 *   message only with `--debug`; every JSON document carries it whenever the diagnostic has one.
 * - Every write is one string with LF line endings, so output is the same on every platform (P3).
 */
export class DiagnosticsReporterService {
  /**
   * `--debug`: whether each diagnostic printed from now on shows its `detail` under its message. Set
   * once a command's global flags are parsed, before the command runs.
   */
  isDetailShown = false;

  /**
   * @param diagnosticJsonService - renders diagnostics in F4's JSON shape.
   * @param diffReportService - writes the `diff --format json` document, which the action's
   *   `preview` mode writes too.
   */
  constructor(
    private readonly diagnosticJsonService: DiagnosticJsonService,
    private readonly diffReportService: DiffReportService,
  ) {}

  /**
   * Prints a finished run. In `pretty`, a target committed under `build --integrate` names the
   * branch it was committed onto (`generated`, or `codegen/<B>` under `--config-branch`) instead of
   * saying it was written to its output path.
   *
   * @param outcome - its diagnostics, its targets and the failure that ended it, if any.
   * @param format - `--format`.
   * @param exitCode - the exit code the run ends with; the JSON result's `isFailing` is whether it
   *   is `1`.
   */
  reportOutcome(outcome: IBuildOutcome, format: OutputFormat, exitCode: ExitCode): void {
    if (format === OutputFormat.json) {
      this.writeJson(this.toJsonReport(outcome, exitCode === ExitCode.failed));
      return;
    }
    if (format === OutputFormat.jsonl) {
      this.writeOut(`${JSON.stringify(this.toJsonReport(outcome, exitCode === ExitCode.failed))}
`);
      return;
    }
    const lines = [
      ...outcome.diagnostics.map((diagnostic) => this.renderDiagnostic(diagnostic)),
      ...outcome.writtenTargets.map((writtenTarget) => this.renderWrittenTarget(writtenTarget)),
      ...outcome.failedTargets.map(
        (target) =>
          `Did not write ${target}: it has a shape it cannot write yet (Unsupported/NotYetWritten) or a failed lint or test step, so its output path is unchanged.`,
      ),
      this.renderSummary(outcome),
    ];
    this.writeOut(`${lines.join('\n')}\n`);
    if (outcome.error !== null) {
      this.writeErr(`error: ${outcome.error.message}\n`);
    }
  }

  /**
   * Prints a finished `init`: under `pretty`, the files it wrote and the diff against the config it
   * wrote beside, then the diagnostic pass as for `lint`; under `json` and `jsonl` the same document
   * as `lint`.
   *
   * @param outcome - what `init` wrote and the findings.
   * @param format - `--format`.
   * @param exitCode - the exit code the run ends with.
   */
  reportInit(outcome: IInitOutcome, format: OutputFormat, exitCode: ExitCode): void {
    if (format === OutputFormat.pretty) {
      const written = [outcome.configPath, outcome.workspaceFilePath]
        .filter((path) => path !== null)
        .map((path) => `Wrote ${path}`);
      const lines = outcome.diff === null ? written : [...written, outcome.diff];
      if (lines.length > 0) {
        this.writeOut(`${lines.join('\n')}\n`);
      }
    }
    this.reportOutcome(outcome, format, exitCode);
  }

  /**
   * Prints a finished `spec --transformed` run: the document on stdout, when there is one, and the
   * diagnostics on stderr.
   *
   * @param outcome - the transformed document and the findings.
   * @param format - `--format`: YAML or JSON for the document, lines or F4's JSON array for the
   *   diagnostics.
   * @remarks
   * The YAML is written without anchors or aliases and without folding long lines, so it reads as
   * the document is, in source key order.
   */
  reportSpecOutcome(outcome: ISpecOutcome, format: OutputFormat): void {
    if (format === OutputFormat.json) {
      if (outcome.document !== null) {
        this.writeJson(outcome.document);
      }
      this.writeErr(this.diagnosticJsonService.toJson(outcome.diagnostics));
      return;
    }
    if (outcome.document !== null) {
      this.writeOut(stringify(outcome.document, { aliasDuplicateObjects: false, lineWidth: 0 }));
    }
    if (outcome.diagnostics.length > 0) {
      const lines = outcome.diagnostics.map((diagnostic) => this.renderDiagnostic(diagnostic));
      this.writeErr(`${lines.join('\n')}\n`);
    }
  }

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
      this.writeJson(jsonReport);
      return;
    }
    const lines = [
      ...(report.runtime === null ? [] : [`runtime ${report.runtime}`]),
      ...report.results.flatMap((result) => this.renderScenarioResult(result)),
      ...report.uncoveredRows.map((row) => `UNCOVERED ${row}`),
      ...report.exceptedRows.map((row) => `EXCEPTED ${row}`),
      this.renderConformanceSummary(report.results),
    ];
    this.writeOut(`${lines.join('\n')}\n`);
  }

  /**
   * Prints a finished `stainlex diff` run on stdout (F41).
   *
   * @param outcome - the changes, the findings and the acknowledged breaks.
   * @param format - `--format`.
   * @remarks
   * Under `json` it prints `DiffReportService`'s document, whose `isFailing` is the outcome's
   * verdict, the same verdict the exit code is decided from.
   * Under `pretty` it prints a line per change (`<verdict> <kind> <target>:<path>`), a line per
   * baseline check, each finding, a line per acknowledged break with its reason, and a summary.
   */
  reportDiff(outcome: IDiffOutcome, format: OutputFormat): void {
    if (format === OutputFormat.json) {
      this.writeOut(this.diffReportService.renderJson(outcome));
      return;
    }
    const lines = [
      ...outcome.targets.flatMap(({ target, changes }) =>
        changes.map((change) => `${change.verdict} ${change.kind} ${target}:${change.path}`),
      ),
      ...outcome.baselines.map(
        ({ target, checkedFiles }) =>
          `Checked ${checkedFiles.length} baseline test file(s) of ${target}.`,
      ),
      ...outcome.diagnostics.map((diagnostic) => this.renderDiagnostic(diagnostic)),
      ...outcome.acknowledged.map(
        ({ diagnostic, reason }) =>
          `acknowledged ${diagnostic.code} ${diagnostic.location.surface?.target ?? ''}:${diagnostic.location.surface?.symbol ?? ''} (${reason ?? 'no reason given'})`,
      ),
      `${outcome.diagnostics.length} diagnostic(s), ${outcome.acknowledged.length} acknowledged; the run ${outcome.isFailing ? 'failed' : 'succeeded'}.`,
    ];
    this.writeOut(`${lines.join('\n')}\n`);
  }

  /**
   * Prints a finished `adopt`: each finding, the lines that say what each step found, and a summary.
   *
   * @param outcome - the run's findings and whether it failed.
   * @param stepLines - what the steps found, one line each, already worded.
   */
  reportAdopt(outcome: IAdoptOutcome, stepLines: readonly string[]): void {
    const lines = [
      ...outcome.diagnostics.map((diagnostic) => this.renderDiagnostic(diagnostic)),
      ...stepLines,
      `${String(outcome.diagnostics.length)} diagnostic(s); the run ${outcome.isFailing ? 'failed' : 'succeeded'}.`,
    ];
    this.writeOut(`${lines.join('\n')}\n`);
  }

  /**
   * Prints a JSON schema: the config schema for `schema`, the result schema for `schema --result`.
   *
   * @param schema - the schema.
   */
  reportSchema(schema: SchemaObject): void {
    this.writeJson(schema);
  }

  /**
   * Prints a workspace: the one `workspace status` discovered, with discovery's findings, or the
   * one `workspace init` wrote.
   *
   * @param status - the workspace, every path relative to its root, and the findings.
   * @param format - `--format`: lines on stdout and each finding on stderr under `pretty`,
   *   {@link IWorkspaceStatusReport} on stdout under `json`.
   * @param isWritten - whether `workspace init` just wrote its file, which `pretty` says first.
   */
  reportWorkspace(status: IWorkspaceStatus, format: OutputFormat, isWritten: boolean): void {
    const { workspace } = status;
    if (format === OutputFormat.json) {
      const report: IWorkspaceStatusReport = {
        schemaVersion: cliResultSchemaVersion,
        workspaceFile: workspace.workspaceFilePath,
        config: workspace.configPath,
        specs: workspace.specPaths,
        targets: workspace.targetOutputPaths,
        generatorVersion: workspace.generatorVersion,
        diagnostics: this.diagnosticJsonService.toOrderedDiagnostics(status.diagnostics),
      };
      this.writeJson(report);
      return;
    }
    this.writeOut(`${this.renderWorkspace(status, isWritten).join('\n')}\n`);
    if (status.diagnostics.length > 0) {
      const findings = status.diagnostics.map((diagnostic) => this.renderDiagnostic(diagnostic));
      this.writeErr(`${findings.join('\n')}\n`);
    }
  }

  /**
   * A workspace's lines under `pretty`: what `workspace init` wrote, when it did, then one line per
   * field.
   */
  private renderWorkspace(status: IWorkspaceStatus, isWritten: boolean): string[] {
    const { workspace } = status;
    const targets = workspace.targetOutputPaths.map(
      ({ target, outputPath }) => `${target} -> ${outputPath}`,
    );
    return [
      ...(isWritten ? [`Wrote ${workspace.workspaceFilePath ?? 'the workspace file'}.`] : []),
      `Workspace file: ${workspace.workspaceFilePath ?? 'none'}`,
      `Config: ${workspace.configPath}`,
      `Specs: ${workspace.specPaths.length === 0 ? 'none' : workspace.specPaths.join(', ')}`,
      `Targets: ${targets.length === 0 ? 'none' : targets.join(', ')}`,
      `Generator version: ${workspace.generatorVersion ?? 'not pinned'}`,
    ];
  }

  /**
   * Prints a run that threw.
   *
   * @param error - what was thrown.
   * @param debug - `--debug`: print the stack trace of an internal fault.
   * @remarks
   * Commander has already printed its own usage errors through {@link writeErr}, so they are not
   * printed twice.
   */
  reportError(error: unknown, debug: boolean): void {
    if (error instanceof CommanderError) {
      return;
    }
    if (error instanceof DomainException) {
      this.writeErr(`error: ${error.message}\n`);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    const detail =
      debug && error instanceof Error
        ? (error.stack ?? message)
        : 'Run again with --debug for the stack trace.';
    this.writeErr(`internal error: ${message}\n${detail}\n`);
  }

  /**
   * Drops stdout's output quietly once its reader has closed (`stainlex --help | head -1`, or a large
   * `--format json` piped into `head`), so the run ends with the exit code it decides itself. Called once, by the
   * entry point.
   *
   * @remarks
   * A write after the reader closed fails with `EPIPE`, which Node raises as an `error` event on stdout; unhandled,
   * it prints a stack trace and exits `1`. Nothing more can reach that reader, so every such failure is ignored and
   * the run goes on: a run that succeeds exits `0`, and one that fails keeps its `1` or `2`, so `set -o pipefail`
   * still sees the failure. Any other stdout error is thrown again, as before.
   */
  ignoreClosedReader(): void {
    process.stdout.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') {
        throw error;
      }
    });
  }

  /**
   * Writes text to stdout, for commander's help and version output and for results.
   *
   * @param text - the text, already ending in a newline.
   */
  writeOut(text: string): void {
    process.stdout.write(text);
  }

  /**
   * Writes text to stderr, for commander's usage errors.
   *
   * @param text - the text, already ending in a newline.
   */
  writeErr(text: string): void {
    process.stderr.write(text);
  }

  /**
   * Writes one JSON document on stdout: two-space indented, ending in a line feed.
   */
  private writeJson(
    document:
      IJsonReport | IConformanceJsonReport | IWorkspaceStatusReport | SchemaObject | IJsonObject,
  ): void {
    this.writeOut(`${JSON.stringify(document, null, 2)}\n`);
  }

  /**
   * The `--format json` document, with every key in a fixed order (P3).
   *
   * @param isFailing - whether the run exits `1`.
   */
  private toJsonReport(outcome: IBuildOutcome, isFailing: boolean): IJsonReport {
    return {
      schemaVersion: cliResultSchemaVersion,
      isFailing,
      diagnostics: this.diagnosticJsonService.toOrderedDiagnostics(outcome.diagnostics),
      writtenTargets: outcome.writtenTargets.map((writtenTarget) => ({
        target: writtenTarget.target,
        outputPath: writtenTarget.outputPath,
        fileCount: writtenTarget.fileCount,
        committedBranch: writtenTarget.committedBranch ?? null,
      })),
      failedTargets: outcome.failedTargets,
      error:
        outcome.error === null
          ? null
          : {
              code: outcome.error.code,
              message: outcome.error.message,
              exitCode: outcome.error.exitCode,
            },
    };
  }

  /**
   * One diagnostic: severity, code and location, then the message, the fix and, under `--debug`, the
   * detail, indented.
   */
  renderDiagnostic(diagnostic: IDiagnostic): string {
    const location = diagnostic.location.spec ?? diagnostic.location.config;
    const header = [
      diagnostic.severity,
      diagnostic.code,
      location === null ? null : this.renderLocation(location),
      diagnostic.target === null ? null : `[${diagnostic.target}]`,
    ]
      .filter((part) => part !== null)
      .join(' ');
    const fix = diagnostic.fix === null ? [] : [`  fix: ${diagnostic.fix}`];
    const shownDetail = this.isDetailShown ? diagnostic.detail : undefined;
    const detail = shownDetail === undefined ? [] : [`  detail: ${shownDetail}`];
    const message = `  ${diagnostic.message.replaceAll('\n', '\n  ')}`;
    return [header, message, ...fix, ...detail].join('\n');
  }

  /**
   * `file:line:column`, then the key path or JSON pointer that names the place.
   */
  private renderLocation(location: ISpecLocation | IConfigLocation): string {
    const place = 'keyPath' in location ? location.keyPath : location.jsonPointer;
    return `${location.file}:${location.line}:${location.column} ${place}`;
  }

  /**
   * One written target. Only a target whose lint and test steps passed is written; a target whose
   * writer declares no check command says that none ran, never that they passed.
   */
  private renderWrittenTarget(writtenTarget: IWrittenTarget): string {
    const checks = writtenTarget.hasCheckCommands
      ? 'lint and tests passed'
      : 'no lint or test command was run for this target';
    if (writtenTarget.committedBranch !== undefined) {
      return `Committed ${writtenTarget.target} to the '${writtenTarget.committedBranch}' branch of ${writtenTarget.outputPath} (${writtenTarget.fileCount} files; nothing is committed when it already matches the branch tip); the working tree is untouched; ${checks}.`;
    }
    return `Wrote ${writtenTarget.target} to ${writtenTarget.outputPath} (${writtenTarget.fileCount} files); ${checks}.`;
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

  /**
   * The count of diagnostics and whether the run failed.
   */
  private renderSummary(outcome: IBuildOutcome): string {
    const result = outcome.isFailing ? 'failed' : 'succeeded';
    return `${outcome.diagnostics.length} diagnostic(s); the run ${result}.`;
  }
}
