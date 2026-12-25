import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';

import { ConfigFileNotFoundException, type IStainlessConfig, toPosixPath } from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  FailOnThreshold,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import {
  type IImportFileSummary,
  type IImportPipelinePlan,
  type IImportPipelineRequest,
  type IImportPlan,
  type IImportSourceMatch,
  type IImportSummary,
  ImportFileChangeKind,
  ImportSource,
} from '@stainlex/migrate';

import { noTargetsOutcome } from '../constants/no-targets-outcome.constant.js';
import { ImportOverwritesConfigException } from '../exceptions/import-overwrites-config.exception.js';
import { InitConfigInvalidException } from '../exceptions/init-config-invalid.exception.js';
import type { IImportRun } from '../interfaces/i-import-run.js';
import type { IInitImportParts } from '../interfaces/i-init-import-parts.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';
import type { INamedProject } from '../interfaces/i-named-project.js';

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
        ...this.resolveNamedProject(directory, request.configOverride, request.from),
        apiName: request.apiName,
        targets: request.targets ?? [],
        org: request.org,
        specOverrides: request.specOverrides.map((path) => toPosixPath(resolve(directory, path))),
        isDirtyAllowed: request.isDirtyAllowed,
      },
      collector,
    );
    return run === null ? null : this.toInitOutcome(request, directory, run, collector);
  }

  /**
   * Finds the project a `--config` naming a Stainless config asks to import: the config's folder,
   * which need not be the one the command runs in.
   *
   * @param directory - the start directory, absolute.
   * @param configOverride - the `--config` value, or `null`.
   * @param from - the `--from` value, or `null`.
   * @returns the project's directory and source; the start directory and `from` as given when
   *   `--config` names no Stainless config, or `--from` names another source.
   * @throws ConfigFileNotFoundException when `--config` names a Stainless config that is not there and
   *   was not moved.
   */
  resolveNamedProject(
    directory: string,
    configOverride: string | null,
    from: ImportSource | null,
  ): INamedProject {
    const { stainlessFileScanService } = this.parts;
    const configPath = configOverride === null ? null : resolve(directory, configOverride);
    const isStainless = from === null || from === ImportSource.stainless;
    if (
      configPath === null ||
      !isStainless ||
      !stainlessFileScanService.isStainlessConfigName(configPath)
    ) {
      return { projectDirectory: directory, from };
    }
    const isPresent = existsSync(configPath);
    if (!isPresent && stainlessFileScanService.findMovedConfig(configPath) === null) {
      throw new ConfigFileNotFoundException(toPosixPath(configPath));
    }
    return {
      projectDirectory: stainlessFileScanService.findProjectDirectory(configPath),
      // One that is gone was moved already, so there may be nothing left to import.
      from: isPresent ? ImportSource.stainless : from,
    };
  }

  /**
   * Detects the source and plans its import, writing nothing: `migrate`'s preview.
   *
   * @param request - the pipeline request; the start directory is absolute.
   * @param collector - receives the import's findings.
   * @returns the source, the plan and the files it writes, or `null` when there is no source.
   */
  async plan(
    request: IImportPipelineRequest,
    collector: DiagnosticCollector,
  ): Promise<IImportRun | null> {
    const { importPipelineService } = this.parts;
    const planned = await importPipelineService.plan(request, collector);
    return planned === null
      ? null
      : { ...planned, writes: importPipelineService.listWrites(planned.plan), applied: null };
  }

  /**
   * Finds the config stainlex already has in the project, with which `init` has nothing to do.
   *
   * @param directory - the start directory, absolute.
   * @param projectDirectory - the project `--config` named, or the start directory again.
   * @returns the config, relative to the start directory and POSIX, or `null`.
   */
  findExistingConfig(directory: string, projectDirectory: string): string | null {
    const path = this.parts.importPipelineService.findStainlexConfig(projectDirectory);
    return path === null ? null : this.toRelativePath(directory, path);
  }

  /**
   * Refuses to guess a new config for a project that has a Stainless one in a folder below. A guess
   * would name the organization, the options and the packages differently, so the next build would
   * write another SDK.
   *
   * @param directory - the start directory, absolute.
   * @throws PipelineStoppedException with a fatal `Migration/NotMigrated` naming each config below,
   *   and the command that moves it.
   */
  async assertNoStainlessConfigBelow(directory: string): Promise<void> {
    const configs = await this.parts.importPipelineService.findStainlessConfigsBelow(directory);
    if (configs.length === 0) {
      return;
    }
    const commands = configs.map((config) => `\`stainlex init --config ${config}\``);
    const isOnlyOne = configs.length === 1;
    const diagnostic: IDiagnostic = {
      code: 'Migration/NotMigrated',
      severity: DiagnosticSeverity.fatal,
      message: `This project already has ${isOnlyOne ? 'a Stainless config' : 'Stainless configs'} in a folder below (${configs.join(', ')}), so init guesses no new one. Run ${commands.join(' and ')} to move ${isOnlyOne ? 'it' : 'them'}.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: `Run ${commands.join(' and ')}. For a new project of its own, run \`stainlex init\` in that project's folder.`,
      detail: configs.join('\n'),
    };
    throw new PipelineStoppedException(diagnostic);
  }

  /**
   * Plans, checks and applies an import.
   *
   * @param request - the pipeline request; the start directory is absolute.
   * @param collector - receives the import's findings.
   * @returns the plan and what the apply did, or `null` when there is no source. When the config
   *   did not load and the import has an Error, `applied` is `null` and the plan changes no file.
   * @throws InitConfigInvalidException when the planned config does not load and the import raised
   *   no Error.
   * @throws ImportOverwritesConfigException when a foreign import would write over an existing
   *   `stainlex.yml`.
   */
  async run(
    request: IImportPipelineRequest,
    collector: DiagnosticCollector,
  ): Promise<IImportRun | null> {
    const { importPipelineService, diagnosticsModule } = this.parts;
    const planned = await this.plan(request, collector);
    if (planned === null) {
      return null;
    }
    const { plan } = planned;
    this.assertNotOverwriting(planned);
    const loadFindings =
      plan.configText === null ? [] : this.checkConfigLoads(plan.configPath, plan.configText);
    if (loadFindings.length > 0) {
      if (
        !diagnosticsModule.failOnPolicyService.isFailing(collector.list(), FailOnThreshold.error)
      ) {
        throw new InitConfigInvalidException(loadFindings);
      }
      const unapplied: IImportPlan = {
        ...plan,
        configText: null,
        workspaceFile: null,
        workspaceFilePath: null,
        fileChanges: [],
      };
      return { ...planned, plan: unapplied, writes: [], applied: null };
    }
    const applied = await importPipelineService.apply({
      startDirectory: request.startDirectory,
      plan,
      isDirtyAllowed: request.isDirtyAllowed,
      collector,
    });
    return { ...planned, applied };
  }

  /**
   * Refuses a foreign import that would write over the `stainlex.yml` already there (design §3.2):
   * only the Stainless import, whose resume compares bytes, may finish over it.
   *
   * @param pipelinePlan - the source and the plan.
   * @throws ImportOverwritesConfigException when it would.
   */
  private assertNotOverwriting({ match, plan }: IImportPipelinePlan): void {
    if (this.isOverwriting(match, plan)) {
      throw new ImportOverwritesConfigException(match.source, toPosixPath(plan.configPath));
    }
  }

  /** Whether applying the plan would replace an existing config with a foreign import. */
  private isOverwriting(match: IImportSourceMatch, plan: IImportPlan): boolean {
    return (
      match.source !== ImportSource.stainless &&
      plan.configText !== null &&
      existsSync(plan.configPath)
    );
  }

  /**
   * Summarises a planned or applied import for the result document and the printed report.
   *
   * @param directory - the start directory, absolute; paths are made relative to it.
   * @param run - the plan, and what the apply did (`applied` `null` for a preview).
   * @returns the summary.
   */
  summarize(directory: string, run: IImportRun): IImportSummary {
    const { plan, match, applied } = run;
    const isRefused = applied === null && this.isOverwriting(match, plan);
    const changes = isRefused ? [] : this.listFileChanges(run);
    return {
      source: match.source,
      existingConfigPath: isRefused ? this.toRelativePath(directory, plan.configPath) : null,
      fileChanges: changes.map((change) => ({
        ...change,
        path: this.toRelativePath(directory, change.path),
        destination:
          change.destination === null ? null : this.toRelativePath(directory, change.destination),
      })),
      checklist: plan.checklist,
      isSourceRetired: applied?.isSourceRetired ?? false,
      undo: applied?.undo ?? null,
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
   * in the collector's order, the first step's paths made relative to the directory. Both read the
   * spec, so a finding they share is kept once.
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
    const seen = new Set<string>();
    for (const diagnostic of [
      ...this.toRelativeDiagnostics(directory, firstDiagnostics),
      ...passDiagnostics,
    ]) {
      const { code, message, location, target } = diagnostic;
      const identity = JSON.stringify([code, message, location, target]);
      if (!seen.has(identity)) {
        seen.add(identity);
        collector.add(diagnostic);
      }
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
   * Lints the imported config and builds `init`'s outcome; a run that left no config (it did not
   * load, or the source names no spec) gets a failing outcome holding the import's Errors.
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
    if (run.applied === null || !existsSync(run.plan.configPath)) {
      return {
        ...noTargetsOutcome,
        diagnostics: this.toRelativeDiagnostics(directory, collector.list()),
        isFailing: true,
        configPath: null,
        workspaceFilePath: null,
        existingConfigPath: null,
        unnamedConfigPaths: [],
        import: summary,
      };
    }
    const { plan } = run;
    const unnamedConfigPaths = plan.unnamedConfigPaths ?? [];
    const isDiscovered = run.applied.isSourceRetired && unnamedConfigPaths.length === 0;
    // Several configs are several projects: a lint of one of them would not judge the import.
    const lintOutcome =
      unnamedConfigPaths.length > 1
        ? { ...noTargetsOutcome, diagnostics: [], isFailing: false }
        : await this.parts.buildService.lint({
            ...request,
            startDirectory: directory,
            configOverride: isDiscovered ? null : plan.configPath,
            isTestStepSkipped: false,
          });
    const diagnostics = this.mergeDiagnostics(directory, collector.list(), lintOutcome.diagnostics);
    return {
      ...lintOutcome,
      diagnostics,
      isFailing:
        lintOutcome.isFailing ||
        this.parts.diagnosticsModule.failOnPolicyService.isFailing(diagnostics, request.failOn),
      configPath: this.findChangedPath(summary, this.toRelativePath(directory, plan.configPath)),
      workspaceFilePath:
        plan.workspaceFilePath === null
          ? null
          : this.findChangedPath(summary, this.toRelativePath(directory, plan.workspaceFilePath)),
      existingConfigPath: null,
      unnamedConfigPaths: unnamedConfigPaths.map((path) => this.toRelativePath(directory, path)),
      import: summary,
    };
  }

  /**
   * A path, when the import wrote it or moved a file onto it, so `init` never says it wrote a file it
   * left alone.
   *
   * @param summary - what the import did.
   * @param path - the path, relative to the start directory.
   * @returns the path, or `null` when the import did not write it.
   */
  private findChangedPath(summary: IImportSummary, path: string): string | null {
    const isChanged = summary.fileChanges.some(
      (change) => (change.destination ?? change.path) === path,
    );
    return isChanged ? path : null;
  }

  /**
   * Every file an import changes, in the order the apply step changes them: the writes, then the
   * moves and removals. A file a move lands on is listed once, as the move.
   *
   * @param run - the import; when it was applied and kept the sources (it has an Error), only the
   *   writes happened.
   * @returns the changes, with absolute paths.
   */
  private listFileChanges({ plan, writes, applied }: IImportRun): readonly IImportFileSummary[] {
    const areSourcesKept = applied !== null && !applied.isSourceRetired;
    const retired = areSourcesKept
      ? []
      : plan.fileChanges.filter(({ kind }) => kind !== ImportFileChangeKind.write);
    const destinations = new Set(retired.map(({ destination }) => destination));
    return [
      ...writes
        .filter(({ path }) => !destinations.has(path))
        .map(({ path }) => ({ kind: ImportFileChangeKind.write, path, destination: null })),
      ...retired.map(({ kind, path, destination }) => ({ kind, path, destination })),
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
