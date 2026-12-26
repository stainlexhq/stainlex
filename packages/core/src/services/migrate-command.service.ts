import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import {
  type DiagnosticCollector,
  type DomainException,
  FailOnThreshold,
} from '@stainlex/diagnostics';
import {
  type IImportPipelineRequest,
  type IImportPlan,
  type IMigrationClassification,
  type IMigrationInputs,
  type IMigrationReport,
  type IMigrationReportRequest,
  ImportSource,
} from '@stainlex/migrate';

import type { IBuildLoaded } from '../interfaces/i-build-loaded.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IImportRun } from '../interfaces/i-import-run.js';
import type { IMigrateOutcome } from '../interfaces/i-migrate-outcome.js';
import type { IMigrateParts } from '../interfaces/i-migrate-parts.js';
import type { IMigrateRequest } from '../interfaces/i-migrate-request.js';
import type { IMigrateSources } from '../interfaces/i-migrate-sources.js';

/**
 * Runs `stainlex migrate` (F46, M19 design §3.2): plans the import `init` would run, and reports how
 * every key and extension is handled. Without `--write` it writes nothing and its report adds the
 * **Files** and **Outside the repository** sections; with `--write` it applies the import through
 * the same pipeline as `init` (D183), then reports on the migrated tree. With `--check-export` it
 * also checks the Stainless export (F46, M7 appendix §B) and folds its findings into the report.
 *
 * @remarks
 * - An import is judged as `init` judges it, SDK model and target checks included, whether it is
 *   previewed or applied, so `migrate` never passes where `init` would fail.
 * - The findings are the import's and the build's: the same discovery, validation, editions,
 *   `openapi.transforms` and unhonoured-key report, with `diagnostics.ignored` applied, so `migrate`
 *   and `build` cannot disagree about a key. Classification adds statuses and owners to them, never
 *   findings of its own.
 * - With no source to import, the report says there is nothing to migrate.
 * - `--from <source>` previews a foreign source even beside `stainlex.yml`; `--write` never writes a
 *   foreign import over it (`ImportOverwritesConfigException`, raised by the shared apply step).
 * - The command fails on any unsuppressed Error or Fatal, whatever `--fail-on` says.
 * - A run that stops before the inputs are valid (an ambiguous config, a config that does not
 *   validate) still gets a report: `inputs`, `editions` and the key lists are then empty and the
 *   findings say why.
 */
export class MigrateCommandService {
  /**
   * @param parts - the import, the source stages, the report writers and the extension scan.
   */
  constructor(private readonly parts: IMigrateParts) {}

  /**
   * Plans (or, with `--write`, applies) the import, then reports on the config and its spec.
   *
   * @param request - where stainlex was run, the overrides, `--from`, `--write` and `--allow-dirty`.
   * @returns the report, its Markdown and whether the run failed.
   * @throws DomainException for a deliberate failure, such as a missing spec, an unsafe working tree
   *   under `--write`, or `--from` naming a source that is not there.
   */
  async migrate(request: IMigrateRequest): Promise<IMigrateOutcome> {
    const directory = resolve(request.startDirectory);
    const importCollector = this.parts.diagnosticsModule.createCollector();
    const run = await this.runImport(request, directory, importCollector);
    const { loaded, diagnostics, error, isPreviewWithoutConfig } = await this.inspectSources(
      request,
      directory,
      run,
    );
    const importSummary =
      run === null ? null : this.parts.initImportService.summarize(directory, run);
    const classification = loaded === null ? null : this.classify(loaded);
    const reportRequest = await this.addExportCheck(request, loaded, {
      inputs: loaded === null ? null : this.toInputs(loaded),
      classification,
      diagnostics: this.parts.initImportService.mergeDiagnostics(
        directory,
        importCollector.list(),
        diagnostics,
      ),
      isIncomplete: error !== null || (classification === null && !isPreviewWithoutConfig),
      importSummary,
    });
    const report = this.parts.migrateModule.migrationReportService.build(reportRequest);
    return this.toOutcome(report, error);
  }

  /**
   * Reads and checks the project the report is about: with no import, the config and spec there are;
   * with one, everything `init` lints, over the project as the import leaves it.
   *
   * @param request - the `migrate` request.
   * @param directory - the start directory, absolute.
   * @param run - the import, or `null` when there is no source.
   * @returns what was loaded and found. Nothing is loaded when the import leaves no config (its
   *   Errors say why), or when the read fails after files were changed: that failure is returned, so
   *   the undo is still printed.
   * @throws DomainException for a deliberate failure when no file was changed.
   */
  private async inspectSources(
    request: IMigrateRequest,
    directory: string,
    run: IImportRun | null,
  ): Promise<IMigrateSources> {
    if (run === null) {
      const sources = await this.parts.buildService.inspectSources(request);
      return { ...sources, error: null, isPreviewWithoutConfig: false };
    }
    const lintRequest = this.toLintRequest(request, directory, run);
    if (lintRequest === null) {
      return { loaded: null, diagnostics: [], error: null, isPreviewWithoutConfig: true };
    }
    const { loaded, diagnostics, error } = await this.parts.buildService.inspectModel(lintRequest);
    if (error !== null && run.applied === null) {
      throw error;
    }
    return { loaded, diagnostics, error, isPreviewWithoutConfig: false };
  }

  /**
   * The run that judges an import as `init`'s lint does: over the files once they are written; over
   * the plan for a foreign source that is only previewed; and over the user's own files for a
   * Stainless preview, whose copy is lossless, so every finding points at a line they have. When that
   * import skips a CLI, the user's own file still has its error, so the plan is judged instead (R92).
   *
   * @param request - the `migrate` request.
   * @param directory - the start directory, absolute.
   * @param run - the import.
   * @returns the request, or `null` when there is no config to judge.
   */
  private toLintRequest(
    request: IMigrateRequest,
    directory: string,
    run: IImportRun,
  ): IBuildRequest | null {
    const lintRequest: IBuildRequest = {
      ...(run.applied === null ? request : this.followMovedConfig(request, directory, run.plan)),
      failOn: FailOnThreshold.error,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    };
    if (run.match.source === ImportSource.stainless) {
      // A preview reads the user's own Stainless files, which discovery otherwise stops on.
      if (run.applied !== null) {
        return lintRequest;
      }
      if (run.plan.isCliSkipped !== true) {
        return { ...lintRequest, isHistoricalRevision: true };
      }
    }
    if (run.applied !== null) {
      return existsSync(run.plan.configPath) ? lintRequest : null;
    }
    const plannedProject = this.parts.plannedProjectService.build(
      run.plan,
      directory,
      request.specOverrides.map((path) => toPosixPath(resolve(directory, path))),
    );
    return plannedProject === null ? null : { ...lintRequest, plannedProject };
  }

  /**
   * Follows a config the import has just moved to its new name: a `--config` naming it is dropped
   * where discovery finds the file, and names the new file where discovery does not.
   *
   * @param request - the `migrate` request.
   * @param directory - the start directory, absolute.
   * @param plan - the applied plan.
   * @returns the request to read the sources with.
   */
  private followMovedConfig(
    request: IMigrateRequest,
    directory: string,
    plan: IImportPlan,
  ): IMigrateRequest {
    const configPath =
      request.configOverride === null ? null : resolve(directory, request.configOverride);
    if (configPath !== null && existsSync(configPath)) {
      return request;
    }
    const isDiscovered = (plan.unnamedConfigPaths ?? []).length === 0;
    const moved = plan.fileChanges.find(({ path }) => path === configPath)?.destination;
    return { ...request, configOverride: isDiscovered ? null : (moved ?? plan.configPath) };
  }

  /**
   * Plans the import, and applies it under `--write`.
   *
   * @param request - the `migrate` request.
   * @param directory - the start directory, absolute.
   * @param collector - receives the import's findings.
   * @returns the plan and what the apply did (`applied` is `null` for a preview), or `null` when
   *   there is no source to import.
   */
  private async runImport(
    request: IMigrateRequest,
    directory: string,
    collector: DiagnosticCollector,
  ): Promise<IImportRun | null> {
    const pipelineRequest: IImportPipelineRequest = {
      startDirectory: directory,
      ...this.parts.stainlessProjectService.resolveNamedProject(
        directory,
        request.configOverride,
        request.from,
      ),
      apiName: request.apiName,
      targets: request.targets,
      org: request.org,
      specOverrides: request.specOverrides.map((path) => toPosixPath(resolve(directory, path))),
      isDirtyAllowed: request.isDirtyAllowed,
    };
    if (request.isWrite) {
      return this.parts.initImportService.run(pipelineRequest, collector);
    }
    return this.parts.initImportService.plan(pipelineRequest, collector);
  }

  /**
   * Adds `--check-export`'s findings to the report's diagnostics, and its manual items to the report
   * request, when the check was asked for and the config loaded.
   *
   * @remarks
   * The findings join the run's own in one collector, so the report orders them together and its
   * verdict counts them: an X1, X2, X6, X7 or X12 Error, or the X7 Fatal, fails the run. A run that
   * did not load its config is already failing, and its findings say why, so no export is read.
   */
  private async addExportCheck(
    request: IMigrateRequest,
    loaded: IBuildLoaded | null,
    base: IMigrationReportRequest,
  ): Promise<IMigrationReportRequest> {
    const { exportCheck } = request;
    if (exportCheck === null || loaded === null || base.inputs === null) {
      return base;
    }
    const collector = this.parts.diagnosticsModule.createCollector();
    for (const diagnostic of base.diagnostics) {
      collector.add(diagnostic);
    }
    const { manualItems } = await this.parts.migrateModule.exportCheckService.check({
      workspaceRoot: loaded.workspace.rootDirectory,
      inputs: base.inputs,
      classification: base.classification,
      configRepository:
        exportCheck.configRepositoryPath === null
          ? null
          : { path: exportCheck.configRepositoryPath, filePath: base.inputs.configPath },
      transformedSpecPath: exportCheck.transformedSpecPath,
      buildRecordPath: exportCheck.buildRecordPath,
      repositoryPaths: exportCheck.repositoryPaths,
      collector,
    });
    return { ...base, diagnostics: collector.list(), manualExportItems: manualItems };
  }

  /** Pairs the report with its Markdown, its verdict and the failure that ended the run, if any. */
  private toOutcome(report: IMigrationReport, error: DomainException | null): IMigrateOutcome {
    return {
      report,
      markdown: this.parts.migrateModule.migrationReportService.renderMarkdown(report),
      isFailing: report.result.isFailing,
      error,
    };
  }

  /**
   * Classifies the keys and extensions of a config that validated; `null` when it did not. A spec
   * that did not load has no extensions to list.
   */
  private classify(loaded: IBuildLoaded): IMigrationClassification | null {
    const { configDocument, config, spec } = loaded;
    if (config === null) {
      return null;
    }
    return this.parts.migrateModule.migrationClassificationService.classify({
      document: configDocument,
      config,
      extensionNames: spec === null ? [] : this.parts.extensionScanService.listExtensionNames(spec),
      // Editions were reported by the source stages; this pass only reads them.
      collector: this.parts.diagnosticsModule.createCollector(),
    });
  }

  /** What was read: relative paths, the discovery rule, the project, the transforms and the hashes. */
  private toInputs(loaded: IBuildLoaded): IMigrationInputs {
    const { inputHashService } = this.parts.openapiModule;
    const { workspace, configDocument, config, spec } = loaded;
    const relative = this.parts.workspaceRelativePathService.toRelativeWorkspace(workspace);
    return {
      configPath: relative.configPath,
      workspaceFilePath: relative.workspaceFilePath,
      discoveryRule: workspace.discoveryStep,
      projectName: workspace.projectName,
      specPaths: relative.specPaths,
      transformCount: config === null ? null : (config.openapi?.transforms?.length ?? 0),
      configHash: inputHashService.md5Hex(configDocument.rawBytes),
      specHash: spec === null ? null : inputHashService.hashSpecSources(spec.sourceFiles),
    };
  }
}
