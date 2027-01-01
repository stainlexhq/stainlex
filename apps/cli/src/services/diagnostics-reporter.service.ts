import type { IJsonObject } from '@stainlex/config';
import {
  cliResultSchemaVersion,
  type DiffReportService,
  type IAdoptOutcome,
  type IBuildOutcome,
  type IInitOutcome,
  type IDiffOutcome,
  type ISpecOutcome,
  type IWorkspaceStatus,
} from '@stainlex/core';
import {
  DiagnosticSeverity,
  noteGroupPhrases,
  type DiagnosticJsonService,
  type IConfigLocation,
  type IDiagnostic,
  type ISpecLocation,
} from '@stainlex/diagnostics';
import type { SchemaObject } from 'ajv';
import { CommanderError } from 'commander';
import { stringify } from 'yaml';

import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { IDiagnosticDisplay } from '../interfaces/i-diagnostic-display.js';
import type { IJsonReport } from '../interfaces/i-json-report.js';
import type { IOutputStreams } from '../interfaces/i-output-streams.js';
import type { IWorkspaceStatusReport } from '../interfaces/i-workspace-status-report.js';
import { renderBuildOutcomeLines } from './build-outcome-lines.function.js';
import { ignoreStreamErrors } from './ignore-stream-errors.function.js';
import { describeThrownError } from './describe-thrown-error.function.js';
import { renderInitText, renderNextStepText } from './import-summary-lines.function.js';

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
 * - `conformance` is printed by `ConformanceReporterService`, through {@link writeOut}.
 * - `schema` prints a JSON schema on stdout.
 * - `workspace init` and `workspace status` print the workspace on stdout: a line per field under
 *   `pretty`, {@link IWorkspaceStatusReport} under `json`.
 * - A run that never produced an outcome (a usage error, an internal fault) is reported on stderr,
 *   in either format.
 * - A diagnostic's `detail` (its owner, phase and evidence, design v1 §5.2) is printed under its
 *   message only with `--debug`; every JSON document carries it whenever the diagnostic has one.
 * - Every write is one string with LF line endings, so output is the same on every platform (P3).
 * - Every write goes through its {@link IOutputStreams}: the process streams for a command line typed at a shell,
 *   buffers for a nested run (M11 task 841).
 */
export class DiagnosticsReporterService {
  /**
   * @param diagnosticJsonService - renders diagnostics in F4's JSON shape.
   * @param diffReportService - writes the `diff --format json` document, which the action's
   *   `preview` mode writes too.
   * @param outputStreams - where stdout and stderr text goes: `processOutputStreams` at a shell.
   */
  constructor(
    private readonly diagnosticJsonService: DiagnosticJsonService,
    private readonly diffReportService: DiffReportService,
    private readonly outputStreams: IOutputStreams,
  ) {}

  /**
   * A reporter that renders exactly as this one does, but writes to other streams: a nested run's buffers.
   *
   * @param outputStreams - where the new reporter writes.
   * @returns a new reporter over the same renderers.
   */
  withOutputStreams(outputStreams: IOutputStreams): DiagnosticsReporterService {
    return new DiagnosticsReporterService(
      this.diagnosticJsonService,
      this.diffReportService,
      outputStreams,
    );
  }

  /**
   * Prints a finished run. In `pretty`, a target committed under `build --integrate` names the
   * branch it was committed onto (`generated`, or `codegen/<B>` under `--config-branch`) instead of
   * saying it was written to its output path.
   *
   * @param outcome - its diagnostics, its targets and the failure that ended it, if any.
   * @param format - `--format`.
   * @param exitCode - the exit code the run ends with; the JSON result's `isFailing` is whether it
   *   is `1`.
   * @param display - `--debug` and `--verbose`: whether to print each diagnostic's `detail`, and
   *   every Note rather than one line per Note code.
   */
  reportOutcome(
    outcome: IBuildOutcome,
    format: OutputFormat,
    exitCode: ExitCode,
    display: IDiagnosticDisplay,
  ): void {
    if (format !== OutputFormat.pretty) {
      this.writeJsonReport(this.toJsonReport(outcome, exitCode === ExitCode.failed), format);
      return;
    }
    const lines = [
      ...(outcome.appliedPatches ?? []).map(({ code, description }) => `${description} (${code})`),
      ...this.renderDiagnostics(outcome.diagnostics, display),
      ...renderBuildOutcomeLines(outcome),
    ];
    this.writeOut(`${lines.join('\n')}\n`);
    if (outcome.error !== null) {
      this.writeErr(`error: ${outcome.error.message}\n`);
    }
  }

  /**
   * Prints a finished `init`: under `pretty`, what it imported (the files, the steps outside the
   * repository and the undo) and the files it wrote, then the diagnostic pass as for `lint` and the
   * next step, or that the project is already set up; under `json` and `jsonl` the same document as `lint`,
   * its `import` member filled when it imported.
   *
   * @param outcome - what `init` wrote and the findings.
   * @param format - `--format`.
   * @param exitCode - the exit code the run ends with.
   * @param display - `--debug` and `--verbose`, as for {@link reportOutcome}.
   */
  reportInit(
    outcome: IInitOutcome,
    format: OutputFormat,
    exitCode: ExitCode,
    display: IDiagnosticDisplay,
  ): void {
    if (format !== OutputFormat.pretty) {
      const report = this.toJsonReport(outcome, exitCode === ExitCode.failed);
      const { existingConfigPath: existingConfig } = outcome;
      this.writeJsonReport({ ...report, import: outcome.import, existingConfig }, format);
      return;
    }
    this.writeOut(renderInitText(outcome));
    if (outcome.existingConfigPath === null || outcome.diagnostics.length > 0) {
      this.reportOutcome(outcome, format, exitCode, display);
    }
    this.writeOut(renderNextStepText(outcome));
  }

  /**
   * Prints a finished `spec --transformed` run: the document on stdout, when there is one, and the
   * diagnostics on stderr.
   *
   * @param outcome - the transformed document and the findings.
   * @param format - `--format`: YAML or JSON for the document, lines or F4's JSON array for the
   *   diagnostics.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   * @remarks
   * The YAML is written without anchors or aliases and without folding long lines, so it reads as
   * the document is, in source key order.
   */
  reportSpecOutcome(
    outcome: ISpecOutcome,
    format: OutputFormat,
    display: IDiagnosticDisplay,
  ): void {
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
      this.writeErr(`${this.renderDiagnostics(outcome.diagnostics, display).join('\n')}\n`);
    }
  }

  /**
   * Prints a finished `stainlex diff` run on stdout (F41).
   *
   * @param outcome - the changes, the findings and the acknowledged breaks.
   * @param format - `--format`.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   * @remarks
   * Under `json` it prints `DiffReportService`'s document, whose `isFailing` is the outcome's
   * verdict, the same verdict the exit code is decided from.
   * Under `pretty` it prints a line per change (`<verdict> <kind> <target>:<path>`), a line per
   * baseline check, each finding, a line per acknowledged break with its reason, and a summary.
   */
  reportDiff(outcome: IDiffOutcome, format: OutputFormat, display: IDiagnosticDisplay): void {
    if (format === OutputFormat.json) {
      this.writeOut(this.diffReportService.renderJson(outcome));
      return;
    }
    const lines = [
      ...outcome.targets.flatMap(({ target, changes }) =>
        changes.map((change) => `${change.verdict} ${change.kind} ${target}:${change.path}`),
      ),
      ...outcome.modelDiff.changedDefaults.map(
        ({ subject, field, baseValue, headValue }) =>
          `changed default ${subject}.${field}: ${baseValue ?? 'none'} to ${headValue ?? 'none'}`,
      ),
      ...outcome.baselines.map(
        ({ target, checkedFiles }) =>
          `Checked ${checkedFiles.length} baseline test file(s) of ${target}.`,
      ),
      ...this.renderDiagnostics(outcome.diagnostics, display),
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
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportAdopt(
    outcome: IAdoptOutcome,
    stepLines: readonly string[],
    display: IDiagnosticDisplay,
  ): void {
    const lines = [
      ...this.renderDiagnostics(outcome.diagnostics, display),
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
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportWorkspace(
    status: IWorkspaceStatus,
    format: OutputFormat,
    isWritten: boolean,
    display: IDiagnosticDisplay,
  ): void {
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
      this.writeErr(`${this.renderDiagnostics(status.diagnostics, display).join('\n')}\n`);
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
   * printed twice. A chunk of stainlex's own that is gone is an upgrade under a running process, which a restart
   * mends; it exits `3` like any fault that is not the user's, and `--debug` adds Node's error.
   */
  reportError(error: unknown, debug: boolean): void {
    if (error instanceof CommanderError) {
      return;
    }
    this.writeErr(describeThrownError(error, debug));
  }

  /**
   * Drops the output quietly once its reader has closed (`stainlex --help | head -1`, or a large
   * `--format json` piped into `head`) or its terminal has, so the run ends with the exit code it decides itself. Called once, by the
   * entry point.
   *
   * @remarks
   * A write after the reader closed fails with `EPIPE`, which Node raises as an `error` event on stdout; unhandled,
   * it prints a stack trace and exits `1`. Nothing more can reach that reader, so every such failure is ignored and
   * the run goes on: a run that succeeds exits `0`, and one that fails keeps its `1` or `2`, so `set -o pipefail`
   * still sees the failure. A closed terminal fails with `EIO` on Linux, on stdout and stderr alike, which would
   * end `stainlex docs` before it has stopped its dev server. Any other error is thrown again, as before.
   */
  ignoreClosedReader(): void {
    ignoreStreamErrors(process.stdout, ['EPIPE', 'EIO']);
    ignoreStreamErrors(process.stderr, ['EIO']);
  }

  /**
   * Writes text to stdout, for commander's help and version output and for results.
   *
   * @param text - the text, already ending in a newline.
   */
  writeOut(text: string): void {
    this.outputStreams.writeOut(text);
  }

  /**
   * Writes text to stderr, for commander's usage errors.
   *
   * @param text - the text, already ending in a newline.
   */
  writeErr(text: string): void {
    this.outputStreams.writeErr(text);
  }

  /**
   * Says on stderr that a build waits for another build's Python check environment, so a pause is never silent (M18
   * task 1350, fix round 1). Bound to the core as its check environment listener.
   *
   * @param directory - the check environment's folder.
   */
  reportCheckEnvironmentWait(directory: string): void {
    this.writeErr(`Waiting for another build's Python check environment (${directory}).\n`);
  }

  /**
   * Writes one JSON document on stdout: two-space indented, ending in a line feed.
   */
  private writeJson(
    document: IJsonReport | IWorkspaceStatusReport | SchemaObject | IJsonObject,
  ): void {
    this.writeOut(`${JSON.stringify(document, null, 2)}\n`);
  }

  /**
   * Writes a result document: indented under `json`, one compact line under `jsonl`.
   *
   * @param report - the document.
   * @param format - `json` or `jsonl`.
   */
  private writeJsonReport(report: IJsonReport, format: OutputFormat): void {
    if (format === OutputFormat.jsonl) {
      this.writeOut(`${JSON.stringify(report)}\n`);
      return;
    }
    this.writeJson(report);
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
      skipped: (outcome.skippedMembers ?? []).map(({ target, name, kind }) => ({
        target,
        member: name,
        kind,
      })),
      applied: outcome.appliedPatches ?? [],
      error:
        outcome.error === null
          ? null
          : {
              code: outcome.error.code,
              message: outcome.error.message,
              exitCode: outcome.error.exitCode,
            },
      import: null,
      existingConfig: null,
    };
  }

  /**
   * The diagnostics' lines. Unless `--verbose`, Notes of one code print as one line with their count,
   * at the place of the first of them; a single Note, and every Warning and Error, print in full.
   *
   * @param diagnostics - the findings, in print order.
   * @param display - `--debug` and `--verbose`.
   */
  renderDiagnostics(diagnostics: readonly IDiagnostic[], display: IDiagnosticDisplay): string[] {
    const isNote = (diagnostic: IDiagnostic): boolean =>
      diagnostic.severity === DiagnosticSeverity.note;
    const noteCounts = new Map<string, number>();
    for (const diagnostic of diagnostics.filter(isNote)) {
      noteCounts.set(diagnostic.code, (noteCounts.get(diagnostic.code) ?? 0) + 1);
    }
    const printedCodes = new Set<string>();
    return diagnostics.flatMap((diagnostic) => {
      const count = noteCounts.get(diagnostic.code) ?? 0;
      if (display.verbose || !isNote(diagnostic) || count < 2) {
        return [this.renderDiagnostic(diagnostic, display.debug)];
      }
      if (printedCodes.has(diagnostic.code)) {
        return [];
      }
      printedCodes.add(diagnostic.code);
      return [`${this.renderNoteGroup(diagnostic.code, count)}; \`--verbose\` lists them.`];
    });
  }

  /**
   * What a run of repeated Notes of one code says: its plural phrase from `noteGroupPhrases`, or the
   * generic `note <code>: <n> notes` for a code with none.
   */
  private renderNoteGroup(code: string, count: number): string {
    const phrase = noteGroupPhrases[code];
    return phrase === undefined
      ? `note ${code}: ${String(count)} notes`
      : phrase.replace('{count}', String(count));
  }

  /**
   * One diagnostic: severity, code and location, then the message, the fix and, under `--debug`, the
   * detail, indented.
   *
   * @param diagnostic - the finding.
   * @param isDetailShown - `--debug`: print each diagnostic's `detail` under its message.
   */
  renderDiagnostic(diagnostic: IDiagnostic, isDetailShown: boolean): string {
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
    const shownDetail = isDetailShown ? diagnostic.detail : undefined;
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
}
