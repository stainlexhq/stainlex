import { relative, resolve } from 'node:path';

import { type IStainlessConfig, toPosixPath } from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  FailOnThreshold,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import {
  type IImportFileSummary,
  type IImportPipelineRequest,
  type IImportPlan,
  type IImportSummary,
  ImportFileChangeKind,
} from '@stainlex/migrate';

import { noTargetsOutcome } from '../constants/no-targets-outcome.constant.js';
import { InitConfigInvalidException } from '../exceptions/init-config-invalid.exception.js';
import type { IImportRun } from '../interfaces/i-import-run.js';
import type { IInitImportParts } from '../interfaces/i-init-import-parts.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';

/**
 * Runs an import for `init` and `migrate --write` (M19 design §3.1, §3.2, §4.2): plan through the
 * migrate package's pipeline, check the planned config loads, guard and apply, and summarise what
 * changed. It also holds the config check and the findings merge both of `init`'s paths share.
 *
 * @remarks
 * - Two entrances, one pipeline (D183): `migrate --write` applies exactly as `init` does, so the
 *   files they write are the same bytes.
 * - A planned config that does not load is a stainlex bug (`InitConfigInvalidException`), unless
 *   the import's own findings hold an Error: then nothing is written, and the run fails naming what
 *   to fix (design §3.3).
 * - `init` never commits; the summary carries the printed undo.
 */
export class InitImportService {
  /**
   * @param parts - the pipeline, the config module, the collector, the build and the path service.
   */
  constructor(private readonly parts: IInitImportParts) {}

  /**
   * `init`'s import branch: detects a source and, when there is one, imports it and lints the
   * written config.
   *
   * @param request - the `init` request.
   * @returns the outcome, or `null` when there is no source and `init` guesses from the spec.
   * @throws ImportWorkingTreeUnsafeException, ImportBackupExistsException,
   *   ImportApplyInterruptedException, ImportSourceNotFoundException, InitConfigInvalidException.
   */
  async importProject(request: IInitRequest): Promise<IInitOutcome | null> {
    const directory = resolve(request.startDirectory);
    const collector = this.parts.diagnosticsModule.createCollector();
    const run = await this.run(
      {
        startDirectory: directory,
        from: request.from,
        apiName: request.apiName,
        targets: request.targets ?? [],
        org: request.org,
        specOverrides: request.specOverrides.map((path) => toPosixPath(resolve(directory, path))),
        isForced: request.isForced,
      },
      collector,
    );
    return run === null ? null : this.toInitOutcome(request, directory, run, collector);
  }

  /**
   * Plans, checks and applies an import.
   *
   * @param request - the pipeline request; the start directory is absolute.
   * @param collector - receives the import's findings.
   * @returns the plan and what the apply did (`applied` is `null` when the config did not load and
   *   the import has an Error), or `null` when there is no source.
   * @throws InitConfigInvalidException when the planned config does not load and the import raised
   *   no Error.
   */
  async run(
    request: IImportPipelineRequest,
    collector: DiagnosticCollector,
  ): Promise<IImportRun | null> {
    const { importPipelineService, diagnosticsModule } = this.parts;
    const pipelinePlan = await importPipelineService.plan(request, collector);
    if (pipelinePlan === null) {
      return null;
    }
    const { plan } = pipelinePlan;
    const loadFindings =
      plan.configText === null ? [] : this.checkConfigLoads(plan.configPath, plan.configText);
    if (loadFindings.length > 0) {
      if (
        !diagnosticsModule.failOnPolicyService.isFailing(collector.list(), FailOnThreshold.error)
      ) {
        throw new InitConfigInvalidException(loadFindings);
      }
      return { ...pipelinePlan, applied: null };
    }
    const applied = await importPipelineService.apply({
      startDirectory: request.startDirectory,
      plan,
      isForced: request.isForced,
      collector,
    });
    return { ...pipelinePlan, applied };
  }

  /**
   * Summarises a planned or applied import for the result document and the printed report.
   *
   * @param directory - the start directory, absolute; paths are made relative to it.
   * @param run - the plan, and what the apply did (`applied` `null` for a preview).
   * @returns the summary.
   */
  summarize(directory: string, run: IImportRun): IImportSummary {
    const { plan, match } = run;
    return {
      source: match.source,
      fileChanges: this.listFileChanges(plan).map((change) => ({
        ...change,
        path: this.toRelativePath(directory, change.path),
        destination:
          change.destination === null ? null : this.toRelativePath(directory, change.destination),
      })),
      checklist: plan.checklist,
      isSourceRetired: run.applied?.isSourceRetired ?? false,
      undo: run.applied?.undo ?? null,
    };
  }

  /**
   * Loads and validates a proposed config from its bytes, before anything is written.
   *
   * @param path - where it will be written, absolute.
   * @param text - its text.
   * @throws InitConfigInvalidException when it does not load or fails the schema.
   */
  assertConfigLoads(path: string, text: string): void {
    const findings = this.checkConfigLoads(path, text);
    if (findings.length > 0) {
      throw new InitConfigInvalidException(findings);
    }
  }

  /**
   * Joins the findings of `init`'s first step (the guess, or the import) with the diagnostic pass's,
   * in the collector's order, the first step's paths made relative to the directory.
   *
   * @param directory - the start directory, absolute.
   * @param firstDiagnostics - the guess's or the import's findings.
   * @param passDiagnostics - the diagnostic pass's findings, already relative.
   * @returns the findings.
   */
  mergeDiagnostics(
    directory: string,
    firstDiagnostics: readonly IDiagnostic[],
    passDiagnostics: readonly IDiagnostic[],
  ): readonly IDiagnostic[] {
    const collector = this.parts.diagnosticsModule.createCollector();
    for (const diagnostic of [
      ...this.toRelativeDiagnostics(directory, firstDiagnostics),
      ...passDiagnostics,
    ]) {
      collector.add(diagnostic);
    }
    return collector.list();
  }

  /**
   * Makes findings' paths relative to the directory `init` ran in.
   *
   * @param directory - the start directory, absolute.
   * @param diagnostics - the findings.
   * @returns the findings, relative.
   */
  toRelativeDiagnostics(directory: string, diagnostics: readonly IDiagnostic[]): IDiagnostic[] {
    const { workspaceRelativePathService } = this.parts;
    return workspaceRelativePathService.toRelativeDiagnostics(
      diagnostics,
      workspaceRelativePathService.createStartScope(directory),
    );
  }

  /**
   * Lints the imported config and builds `init`'s outcome; a run whose config did not load gets a
   * failing outcome with nothing written.
   *
   * @param request - the `init` request.
   * @param directory - the start directory, absolute.
   * @param run - the import.
   * @param collector - the import's findings.
   * @returns the outcome.
   */
  private async toInitOutcome(
    request: IInitRequest,
    directory: string,
    run: IImportRun,
    collector: DiagnosticCollector,
  ): Promise<IInitOutcome> {
    const summary = this.summarize(directory, run);
    if (run.applied === null) {
      return {
        ...noTargetsOutcome,
        diagnostics: this.toRelativeDiagnostics(directory, collector.list()),
        isFailing: true,
        configPath: null,
        workspaceFilePath: null,
        diff: null,
        import: summary,
      };
    }
    const { plan } = run;
    const lintOutcome = await this.parts.buildService.lint({
      ...request,
      startDirectory: directory,
      configOverride: run.applied.isSourceRetired ? null : plan.configPath,
      isTestStepSkipped: false,
    });
    const diagnostics = this.mergeDiagnostics(directory, collector.list(), lintOutcome.diagnostics);
    return {
      ...lintOutcome,
      diagnostics,
      isFailing:
        lintOutcome.isFailing ||
        this.parts.diagnosticsModule.failOnPolicyService.isFailing(diagnostics, request.failOn),
      configPath: this.toRelativePath(directory, plan.configPath),
      workspaceFilePath:
        plan.workspaceFilePath === null
          ? null
          : this.toRelativePath(directory, plan.workspaceFilePath),
      diff: null,
      import: summary,
    };
  }

  /**
   * Every file a plan changes, in the order the apply step changes them: the config and the
   * workspace file first, then the plan's writes, moves and removals.
   *
   * @param plan - the plan.
   * @returns the changes, with absolute paths.
   */
  private listFileChanges(plan: IImportPlan): readonly IImportFileSummary[] {
    const writes: IImportFileSummary[] = [];
    if (plan.configText !== null) {
      writes.push({ kind: ImportFileChangeKind.write, path: plan.configPath, destination: null });
    }
    if (plan.workspaceFilePath !== null) {
      writes.push({
        kind: ImportFileChangeKind.write,
        path: plan.workspaceFilePath,
        destination: null,
      });
    }
    return [
      ...writes,
      ...plan.fileChanges.map(({ kind, path, destination }) => ({ kind, path, destination })),
    ];
  }

  /**
   * Loads and validates a proposed config from its bytes.
   *
   * @param path - where it will be written, absolute.
   * @param text - its text.
   * @returns the messages of the Errors and Fatals the check raised; empty when it loads.
   */
  private checkConfigLoads(path: string, text: string): readonly string[] {
    const { configLoaderService, configValidationService } = this.parts.configModule;
    const collector = this.parts.diagnosticsModule.createCollector();
    let config: IStainlessConfig | null = null;
    try {
      const document = configLoaderService.loadBytes(
        path,
        new TextEncoder().encode(text),
        collector,
      );
      config = configValidationService.validate(document, collector);
    } catch (error) {
      if (error instanceof PipelineStoppedException) {
        return [error.diagnostic.message];
      }
      throw error;
    }
    const findings = collector
      .list()
      .filter(
        ({ severity }) =>
          severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
      )
      .map(({ message }) => message);
    return config === null && findings.length === 0 ? ['The config did not validate.'] : findings;
  }

  /** A path relative to the start directory, POSIX-separated. */
  private toRelativePath(directory: string, path: string): string {
    return toPosixPath(relative(directory, path));
  }
}
