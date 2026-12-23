import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { diff } from 'node:util';

import {
  ConfigFileNotFoundException,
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
import type { ITargetWriter } from '@stainlex/writer-kit';

import {
  initAlongsideConfigFileName,
  initConfigFileName,
  initOutputDirectory,
} from '../constants/init-file-names.constant.js';
import { initTargets } from '../constants/init-targets.constant.js';
import { noTargetsOutcome } from '../constants/no-targets-outcome.constant.js';
import { InitConfigExistsException } from '../exceptions/init-config-exists.exception.js';
import { InitConfigInvalidException } from '../exceptions/init-config-invalid.exception.js';
import { TargetSelectionInvalidException } from '../exceptions/target-selection-invalid.exception.js';
import type { IInitConfigTarget } from '../interfaces/i-init-config-target.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IInitParts } from '../interfaces/i-init-parts.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';

/** The Node operation codes `util.diff` returns: a line only in the first list is `1`, only in the second `-1`. */
const removedLine = 1;
const addedLine = -1;

/**
 * Runs `stainlex init` (F9): guesses a first config from a spec, writes it without replacing
 * anything, then runs the full diagnostic pass over it.
 *
 * @remarks
 * - The guess is the bootstrap package's, and uses no clock, randomness, network or model, so two
 *   runs over one spec write the same bytes (P3, D13). A registered assist provider may add comment
 *   lines only.
 * - Where the directory has no config, `init` writes `stainlex.yml` and the workspace file naming it
 *   (the spec, the config and one `sdks/<target>` output path per target). Where a config exists,
 *   it writes `stainlex.init.yml` beside it and prints what differs, and writes no workspace file,
 *   because one naming the new file would redirect discovery away from the user's config. Where that
 *   file exists too, it refuses with exit `2`.
 * - The config is loaded and validated before it is written, so a config that does not load is
 *   never written.
 * - The workspace file is skipped, not refused, when one already exists: it is the user's.
 * - The diff uses `node:util`'s `diff`, which Node marks experimental (stability 1); the CLI requires
 *   Node 24 or newer, and a test pins the sign of its operations.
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
   * @throws InitConfigExistsException when a config and `stainlex.init.yml` both exist.
   * @throws InitConfigInvalidException when the proposed config does not load, which is a bug.
   */
  async init(request: IInitRequest): Promise<IInitOutcome> {
    const directory = resolve(request.startDirectory);
    const specPath = this.resolveSpecPath(directory, request);
    const target = this.resolveConfigTarget(directory);
    const writers = this.resolveTargetWriters(request);
    const guessCollector = this.parts.diagnosticsModule.createCollector();
    const spec = await this.loadSpec(specPath, request, guessCollector);
    if (spec === null) {
      return this.toUnwrittenOutcome(directory, guessCollector.list());
    }
    const text = this.guessConfig(spec, request, writers, guessCollector);
    this.assertConfigLoads(target.path, text);
    this.writeConfig(target.path, text);
    const workspaceFilePath =
      target.existingPath === null
        ? this.writeWorkspaceFile(directory, specPath, target, writers)
        : null;
    const lintOutcome = await this.parts.buildService.lint({
      ...request,
      startDirectory: directory,
      configOverride: target.path,
      specOverrides: [specPath],
      isTestStepSkipped: false,
    });
    const diagnostics = this.mergeDiagnostics(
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
      configPath: this.toRelativePath(directory, target.path),
      workspaceFilePath,
      diff:
        target.existingPath === null
          ? null
          : this.renderDiff(directory, target.existingPath, target.path, text),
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
   * Where the config goes: `stainlex.yml` when the directory has no config, else `stainlex.init.yml`.
   *
   * @throws InitConfigExistsException when a config exists and so does `stainlex.init.yml`.
   * @throws PipelineStoppedException carrying `Migration/AmbiguousConfigFile` when the directory has
   *   several configs, since `init` cannot say which one to write beside.
   */
  private resolveConfigTarget(directory: string): IInitConfigTarget {
    const { workspaceDiscoveryService } = this.parts.configModule;
    let existingPath: string | null = null;
    try {
      existingPath = toPosixPath(workspaceDiscoveryService.findConfigFile(directory));
    } catch (error) {
      if (!(error instanceof ConfigFileNotFoundException)) {
        throw error;
      }
    }
    const path = toPosixPath(
      resolve(directory, existingPath === null ? initConfigFileName : initAlongsideConfigFileName),
    );
    if (existingPath !== null && statSync(path, { throwIfNoEntry: false }) !== undefined) {
      throw new InitConfigExistsException(path);
    }
    return { path, existingPath };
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
    return bootstrap.initYamlEmitterService.emit({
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
          writers.every(({ languageProfile }) =>
            languageProfile.isClientOptionNameFree(optionName, schemeNames),
          ),
      }),
      unspecifiedOperations: resourceGuess.unspecifiedOperations,
      assistProviders: this.parts.assistProviders,
    });
  }

  /**
   * Loads and validates the proposed config from its bytes before anything is written.
   *
   * @throws InitConfigInvalidException when it does not load or fails the schema.
   */
  private assertConfigLoads(path: string, text: string): void {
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
        throw new InitConfigInvalidException([error.diagnostic.message]);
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
    if (config === null || findings.length > 0) {
      throw new InitConfigInvalidException(findings);
    }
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
    target: IInitConfigTarget,
    writers: readonly ITargetWriter[],
  ): string | null {
    try {
      const workspace = this.parts.configModule.workspaceFileWriterService.write({
        directory,
        specPaths: [specPath],
        configPath: target.path,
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
      rmSync(target.path, { force: true });
      throw error;
    }
  }

  /** The outcome when the spec could not be read: nothing was written, and the run failed. */
  private toUnwrittenOutcome(directory: string, diagnostics: readonly IDiagnostic[]): IInitOutcome {
    return {
      ...noTargetsOutcome,
      diagnostics: this.toRelativeDiagnostics(directory, diagnostics),
      isFailing: true,
      configPath: null,
      workspaceFilePath: null,
      diff: null,
    };
  }

  /** The guess's findings and the pass's, in the collector's order, paths relative to the directory. */
  private mergeDiagnostics(
    directory: string,
    guessDiagnostics: readonly IDiagnostic[],
    passDiagnostics: readonly IDiagnostic[],
  ): readonly IDiagnostic[] {
    const collector = this.parts.diagnosticsModule.createCollector();
    for (const diagnostic of [
      ...this.toRelativeDiagnostics(directory, guessDiagnostics),
      ...passDiagnostics,
    ]) {
      collector.add(diagnostic);
    }
    return collector.list();
  }

  /** Makes the findings' paths relative to the directory `init` ran in. */
  private toRelativeDiagnostics(
    directory: string,
    diagnostics: readonly IDiagnostic[],
  ): IDiagnostic[] {
    const { workspaceRelativePathService } = this.parts;
    return workspaceRelativePathService.toRelativeDiagnostics(
      diagnostics,
      workspaceRelativePathService.createStartScope(directory),
    );
  }

  /**
   * The changed lines between the existing config and the new one: a header, then `-` and `+` lines.
   */
  private renderDiff(
    directory: string,
    existingPath: string,
    newPath: string,
    newText: string,
  ): string {
    const lines = (text: string): string[] => text.split(/\r?\n/);
    const changes = diff(lines(readFileSync(existingPath, 'utf8')), lines(newText))
      .filter(([operation]) => operation === removedLine || operation === addedLine)
      .map(([operation, line]) => `${operation === removedLine ? '-' : '+'} ${line}`);
    return [
      `--- ${this.toRelativePath(directory, existingPath)}`,
      `+++ ${this.toRelativePath(directory, newPath)}`,
      ...changes,
    ].join('\n');
  }

  /** A path relative to the directory `init` ran in, POSIX-separated. */
  private toRelativePath(directory: string, path: string): string {
    return toPosixPath(relative(directory, path));
  }
}
