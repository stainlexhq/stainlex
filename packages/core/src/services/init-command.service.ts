import { rmSync, statSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

import {
  type IStainlessConfig,
  SpecFileNotFoundException,
  TooManyWorkspaceSpecsException,
  toPosixPath,
  WorkspaceFileExistsException,
} from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import type { ISpecDocument } from '@stainlex/openapi';
import { isSdkTargetWriter, type ITargetWriter } from '@stainlex/writer-kit';

import { initConfigFileName, initOutputDirectory } from '../constants/init-file-names.constant.js';
import { initTargets } from '../constants/init-targets.constant.js';
import { unwrittenOutcome } from '../constants/init-unwritten-outcome.constant.js';
import { InitConfigExistsException } from '../exceptions/init-config-exists.exception.js';
import { TargetSelectionInvalidException } from '../exceptions/target-selection-invalid.exception.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IInitParts } from '../interfaces/i-init-parts.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';

/**
 * Runs `stainlex init` (F9, M19 design §3.1): imports an existing Stainless, Fern, Speakeasy or
 * Mintlify project when one is detected, else guesses a first config from a spec, writes it without
 * replacing anything, then runs the full diagnostic pass over it.
 *
 * @remarks
 * - The import is `InitImportService`'s, through the migrate package's pipeline; `migrate --write`
 *   runs the same one.
 * - The guess is the bootstrap package's, and uses no clock, randomness, network or model, so two
 *   runs over one spec write the same bytes (P3, D13). A registered assist provider may add comment
 *   lines only.
 * - Where the directory has no config, `init` writes `stainlex.yml` and the workspace file naming it
 *   (the spec, the config and one `sdks/<target>` output path per target). Where stainlex already has
 *   its config and there is nothing to import, it changes nothing and says so (R40).
 * - The config is loaded and validated before it is written, so a config that does not load is
 *   never written.
 * - The workspace file is skipped, not refused, when one already exists: it is the user's.
 */
export class InitCommandService {
  /**
   * @param parts - the modules and services `init` runs.
   */
  constructor(private readonly parts: IInitParts) {}

  /**
   * Writes the first config and runs the diagnostic pass over it.
   *
   * @param request - where to write, the spec, the `--org` value and the threshold.
   * @returns the findings of the guess and of the pass, what was written, and whether the run failed.
   * @throws SpecFileNotFoundException when no spec is named and the directory has none.
   * @throws TooManyWorkspaceSpecsException when more than one spec is named.
   * @throws InitConfigExistsException when a `stainlex.yml` appears while `init` runs.
   * @throws InitConfigInvalidException when the proposed config does not load, which is a bug.
   * @throws ImportWorkingTreeUnsafeException, ImportBackupExistsException,
   *   ImportApplyInterruptedException or ImportSourceNotFoundException from the import.
   */
  async init(request: IInitRequest): Promise<IInitOutcome> {
    const { initImportService } = this.parts;
    const imported = await initImportService.importProject(request);
    if (imported !== null) {
      return imported;
    }
    const existingConfigPath = initImportService.findExistingConfig(
      resolve(request.startDirectory),
    );
    if (existingConfigPath === null) {
      return this.bootstrap(request);
    }
    const diagnostics = this.reportUnappliedOptions(request, existingConfigPath);
    return {
      ...unwrittenOutcome,
      diagnostics,
      isFailing: this.parts.diagnosticsModule.failOnPolicyService.isFailing(
        diagnostics,
        request.failOn,
      ),
      existingConfigPath,
    };
  }

  /**
   * Says which options asked for something the existing config does not hold, because `init` never
   * changes a config and would else ignore them without a word.
   *
   * @param request - the options.
   * @param existingConfigPath - the config, relative to the start directory.
   * @returns one `Init/OptionNotApplied` Warning naming them, or nothing when the config already has
   *   what they ask for.
   */
  private reportUnappliedOptions(
    request: IInitRequest,
    existingConfigPath: string,
  ): readonly IDiagnostic[] {
    const config = this.readExistingConfig(
      toPosixPath(resolve(request.startDirectory, existingConfigPath)),
    );
    const enabledTargets = Object.keys(config?.targets ?? {});
    const options = [
      ...(request.targets ?? [])
        .filter((target) => !enabledTargets.includes(target))
        .map((target) => `--target ${target}`),
      ...(request.org === null || request.org === config?.organization.name
        ? []
        : [`--org ${request.org}`]),
      ...(request.apiName === null ? [] : [`--api ${request.apiName}`]),
    ];
    if (options.length === 0) {
      return [];
    }
    const collector = this.parts.diagnosticsModule.createCollector();
    collector.add({
      code: 'Init/OptionNotApplied',
      severity: DiagnosticSeverity.warning,
      message: `${options.join(', ')} not applied: ${existingConfigPath} is already the config, and init never changes one.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: `Make the change in ${existingConfigPath} by hand. A new target also needs an \`output_path\` in \`.stainlex/workspace.json\`.`,
    });
    return collector.list();
  }

  /** The config of a project already set up, or `null` when it does not load, which `lint` reports. */
  private readExistingConfig(path: string): IStainlessConfig | null {
    const { configLoaderService, configValidationService } = this.parts.configModule;
    const collector = this.parts.diagnosticsModule.createCollector();
    try {
      return configValidationService.validate(configLoaderService.load(path, collector), collector);
    } catch (error) {
      if (error instanceof PipelineStoppedException) {
        return null;
      }
      throw error;
    }
  }

  /**
   * The spec bootstrap: guesses the config from the spec, writes it and lints it (F9).
   *
   * @param request - where to write, the spec, the `--org` value and the threshold.
   * @returns the findings of the guess and of the pass, what was written, and whether the run failed.
   */
  private async bootstrap(request: IInitRequest): Promise<IInitOutcome> {
    const directory = resolve(request.startDirectory);
    const specPath = this.resolveSpecPath(directory, request);
    const configPath = toPosixPath(resolve(directory, initConfigFileName));
    const writers = this.resolveTargetWriters(request);
    const guessCollector = this.parts.diagnosticsModule.createCollector();
    const spec = await this.loadSpec(specPath, request, guessCollector);
    if (spec === null) {
      return this.toUnwrittenOutcome(directory, guessCollector.list());
    }
    const guessed = this.guessConfig(spec, request, writers, guessCollector);
    this.parts.initImportService.assertConfigLoads(configPath, guessed);
    const text = this.completeConfig(spec, guessed, guessCollector);
    this.writeConfig(configPath, text);
    const workspaceFilePath = this.writeWorkspaceFile(directory, specPath, configPath, writers);
    const lintOutcome = await this.parts.buildService.lint({
      ...request,
      startDirectory: directory,
      configOverride: configPath,
      specOverrides: [specPath],
      isTestStepSkipped: false,
    });
    const diagnostics = this.parts.initImportService.mergeDiagnostics(
      directory,
      guessCollector.list(),
      lintOutcome.diagnostics,
    );
    return {
      ...lintOutcome,
      diagnostics,
      isFailing:
        lintOutcome.isFailing ||
        this.parts.diagnosticsModule.failOnPolicyService.isFailing(diagnostics, request.failOn),
      configPath: this.toRelativePath(directory, configPath),
      workspaceFilePath,
      existingConfigPath: null,
      import: null,
    };
  }

  /**
   * The writers of the targets the config enables: the ones `--target` named, else `initTargets`.
   *
   * @returns the registered writers of those targets, in the registry's order.
   * @throws TargetSelectionInvalidException when a name has no registered writer.
   */
  private resolveTargetWriters(request: IInitRequest): readonly ITargetWriter[] {
    const named = request.targets ?? [];
    const selected = named.length === 0 ? initTargets : named;
    const registered = this.parts.writers.map(({ target }) => target);
    const unknown = selected.find((target) => !registered.includes(target));
    if (unknown !== undefined) {
      throw new TargetSelectionInvalidException(unknown, 'stainlex has no writer', registered);
    }
    return this.parts.writers.filter(({ target }) => selected.includes(target));
  }

  /**
   * The spec to read: the one named, else F2's fallback in the directory.
   *
   * @throws TooManyWorkspaceSpecsException when more than one is named.
   * @throws SpecFileNotFoundException when the named spec is not a file, or there is no fallback.
   */
  private resolveSpecPath(directory: string, request: IInitRequest): string {
    const [named, ...others] = request.specOverrides;
    if (others.length > 0) {
      throw new TooManyWorkspaceSpecsException(request.specOverrides.length, 'stainlex init');
    }
    if (named === undefined) {
      const fallbackPath =
        this.parts.configModule.workspaceDiscoveryService.findFallbackSpecPath(directory);
      if (fallbackPath === null) {
        throw new SpecFileNotFoundException(toPosixPath(directory));
      }
      return fallbackPath;
    }
    const namedPath = toPosixPath(resolve(directory, named));
    if (statSync(namedPath, { throwIfNoEntry: false })?.isFile() !== true) {
      throw new SpecFileNotFoundException(namedPath, true);
    }
    return namedPath;
  }

  /**
   * Loads the spec with no transforms, since there is no config yet.
   *
   * @returns the spec, or `null` when it is not valid OpenAPI or a Fatal stopped the load; the
   *   findings are in the collector.
   */
  private async loadSpec(
    specPath: string,
    request: IInitRequest,
    collector: DiagnosticCollector,
  ): Promise<ISpecDocument | null> {
    try {
      return await this.parts.openapiModule.specLoaderService.load(
        {
          specPaths: [specPath],
          allowRemoteRefs: request.allowRemoteRefs,
          readPaths: [],
          transforms: [],
          configPositions: null,
        },
        collector,
      );
    } catch (error) {
      if (!(error instanceof PipelineStoppedException)) {
        throw error;
      }
      if (!collector.list().includes(error.diagnostic)) {
        collector.add(error.diagnostic);
      }
      return null;
    }
  }

  /**
   * Guesses the resources, methods, models, pagination, auth, environments and editions, and emits
   * the config. `Name/Collision` warnings go to the collector.
   */
  private guessConfig(
    spec: ISpecDocument,
    request: IInitRequest,
    writers: readonly ITargetWriter[],
    collector: DiagnosticCollector,
  ): string {
    const { document, positions } = spec;
    const bootstrap = this.parts.bootstrapModule;
    const organizationName = request.org ?? document.info.title;
    const resourceGuess = bootstrap.resourceGuessService.guess(document, positions);
    const methods = bootstrap.methodGuessService.nameMethods(resourceGuess, collector);
    const text = bootstrap.initYamlEmitterService.emit({
      organizationName,
      methods,
      models: bootstrap.modelGuessService.guessModels(document, methods),
      pagination: bootstrap.paginationGuessService.guessPagination(document, methods),
      auth: bootstrap.authGuessService.guess(document, {
        org: organizationName,
        collector,
        positions,
        targets: writers.map(({ target }) => target),
        isClientOptionNameFree: (optionName, schemeNames) =>
          writers
            .filter(isSdkTargetWriter)
            .every(({ languageProfile }) =>
              languageProfile.isClientOptionNameFree(optionName, schemeNames),
            ),
      }),
      unspecifiedOperations: resourceGuess.unspecifiedOperations,
      assistProviders: this.parts.assistProviders,
    });
    return this.parts.readmeSettingsConfigService.apply(spec, text, collector);
  }

  /** Adds what the enabled targets need and the spec does not name, and its hand-written samples. */
  private completeConfig(
    spec: ISpecDocument,
    configText: string,
    collector: DiagnosticCollector,
  ): string {
    const { importTargetCompletionService, specCodeSamplesService } = this.parts;
    const completed = importTargetCompletionService.completeGuess(configText, collector);
    return specCodeSamplesService.apply(spec, completed, [], collector);
  }

  /**
   * Writes the config, never over a file.
   *
   * @throws InitConfigExistsException when the file appeared after the check.
   */
  private writeConfig(path: string, text: string): void {
    try {
      writeFileSync(path, text, { flag: 'wx' });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
        throw new InitConfigExistsException(path);
      }
      throw error;
    }
  }

  /**
   * Writes the workspace file naming the spec, the new config and one output path per target.
   *
   * @returns its path relative to the directory, or `null` when a workspace file already exists,
   *   which `init` leaves as it is.
   * @throws whatever the writer refuses with (an overlapping output path, a refused write), after
   *   removing the config this run wrote, so a failed `init` leaves nothing behind and a rerun takes
   *   the same branch.
   */
  private writeWorkspaceFile(
    directory: string,
    specPath: string,
    configPath: string,
    writers: readonly ITargetWriter[],
  ): string | null {
    try {
      const workspace = this.parts.configModule.workspaceFileWriterService.write({
        directory,
        specPaths: [specPath],
        configPath,
        targetOutputPaths: writers.map(({ target }) => ({
          target,
          outputPath: `${initOutputDirectory}/${target}`,
        })),
      });
      return workspace.workspaceFilePath === null
        ? null
        : this.toRelativePath(directory, workspace.workspaceFilePath);
    } catch (error) {
      if (error instanceof WorkspaceFileExistsException) {
        return null;
      }
      rmSync(configPath, { force: true });
      throw error;
    }
  }

  /** The outcome when the spec could not be read: nothing was written, and the run failed. */
  private toUnwrittenOutcome(directory: string, diagnostics: readonly IDiagnostic[]): IInitOutcome {
    return {
      ...unwrittenOutcome,
      diagnostics: this.parts.initImportService.toRelativeDiagnostics(directory, diagnostics),
      isFailing: true,
    };
  }

  /** A path relative to the directory `init` ran in, POSIX-separated. */
  private toRelativePath(directory: string, path: string): string {
    return toPosixPath(relative(directory, path));
  }
}
