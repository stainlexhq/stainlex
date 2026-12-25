import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { ConfigFileNotFoundException, toPosixPath } from '@stainlex/config';
import { type DiagnosticCollector, DomainException } from '@stainlex/diagnostics';
import type {
  IImportPipelineRequest,
  IMigrationClassification,
  IMigrationInputs,
  IMigrationReport,
  IMigrationReportRequest,
} from '@stainlex/migrate';

import type { IBuildLoaded } from '../interfaces/i-build-loaded.js';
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
    const reportRequest = await this.addExportCheck(request, loaded, {
      inputs: loaded === null ? null : this.toInputs(loaded),
      classification: loaded === null ? null : this.classify(loaded),
      diagnostics: [
        ...this.parts.initImportService.toRelativeDiagnostics(directory, importCollector.list()),
        ...diagnostics,
      ],
      isPreviewWithoutConfig,
      importSummary,
    });
    const report = this.parts.migrateModule.migrationReportService.build(reportRequest);
    return this.toOutcome(report, error);
  }

  /**
   * Reads the config and the spec as they are once the import has run.
   *
   * @param request - the `migrate` request.
   * @param directory - the start directory, absolute.
   * @param run - the import, or `null` when there is no source.
   * @returns what was loaded and found. Nothing is loaded when the import leaves no config to read
   *   (the preview of a project stainlex has no config for yet, or an import whose Errors say why),
   *   or when the read fails after files were changed: that failure is returned, so the undo is
   *   still printed.
   * @throws DomainException for a deliberate failure when no file was changed.
   */
  private async inspectSources(
    request: IMigrateRequest,
    directory: string,
    run: IImportRun | null,
  ): Promise<IMigrateSources> {
    const isApplied = run !== null && run.applied !== null;
    try {
      const sources = await this.parts.buildService.inspectSources(
        isApplied ? this.dropMovedOverride(request, directory) : request,
      );
      return { ...sources, error: null, isPreviewWithoutConfig: false };
    } catch (error) {
      if (run !== null && error instanceof DomainException) {
        return this.toStoppedSources(error, isApplied, request.configOverride !== null);
      }
      throw error;
    }
  }

  /**
   * What `migrate` reports when its import was planned or applied but the sources then failed to read.
   *
   * @param error - the deliberate failure.
   * @param isApplied - whether the import changed files, so its undo must still be printed.
   * @param isConfigNamed - whether `--config` named the config that was looked for.
   * @returns nothing loaded: a preview where no config exists yet, or the failure after an apply.
   * @throws DomainException the failure itself, when neither applies.
   */
  private toStoppedSources(
    error: DomainException,
    isApplied: boolean,
    isConfigNamed: boolean,
  ): IMigrateSources {
    if (error instanceof ConfigFileNotFoundException && !isConfigNamed) {
      return { loaded: null, diagnostics: [], error: null, isPreviewWithoutConfig: true };
    }
    if (isApplied) {
      return { loaded: null, diagnostics: [], error, isPreviewWithoutConfig: false };
    }
    throw error;
  }

  /**
   * Drops a `--config` naming a Stainless file the import has just moved, so discovery finds the file
   * under its new name.
   *
   * @param request - the `migrate` request.
   * @param directory - the start directory, absolute.
   * @returns the request to read the sources with.
   */
  private dropMovedOverride(request: IMigrateRequest, directory: string): IMigrateRequest {
    const { configOverride } = request;
    const isMoved = configOverride !== null && !existsSync(resolve(directory, configOverride));
    return isMoved ? { ...request, configOverride: null } : request;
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
      from: request.from,
      apiName: null,
      targets: [],
      org: null,
      specOverrides: request.specOverrides.map((path) => toPosixPath(resolve(directory, path))),
      isDirtyAllowed: request.isDirtyAllowed,
    };
    if (request.isWrite) {
      return this.parts.initImportService.run(pipelineRequest, collector);
    }
    const planned = await this.parts.initImportService.plan(pipelineRequest, collector);
    return planned === null ? null : { ...planned, applied: null };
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
