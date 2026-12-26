import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  PipelineStoppedException,
} from '@stainlex/diagnostics';

import { toPosixPath } from '../constants/posix-path.constant.js';
import {
  stainlessConfigFileName,
  stainlessPerProjectConfigSuffix,
} from '../constants/stainless-file-catalogue.constant.js';
import {
  stainlexConfigFileName,
  stainlexDirectoryName,
  stainlexPerProjectConfigSuffix,
} from '../constants/workspace-file-names.constant.js';
import { ConfigDiscoveryStep } from '../enums/config-discovery-step.enum.js';
import { ConfigFileMovedException } from '../exceptions/config-file-moved.exception.js';
import { ConfigFileNotFoundException } from '../exceptions/config-file-not-found.exception.js';
import type { IConfigChoice } from '../interfaces/i-config-choice.js';
import type { IDiscoveryRequest } from '../interfaces/i-discovery-request.js';
import type { IWorkspaceFile } from '../interfaces/i-workspace-file.js';
import type { ConfigDiagnosticService } from './config-diagnostic.service.js';
import type { StainlessFileScanService } from './stainless-file-scan.service.js';

/** How every Stainless workspace file name ends, and no Stainless config name does. */
const workspaceFileEnding = 'workspace.json';

/**
 * Chooses the config file of a run by the rules of M19 design §2.2 and §2.3, and reports the
 * Stainless files that are still around.
 *
 * @remarks
 * Working tree: `--config`, then the workspace file's `stainless_config`, then `stainlex.yml` in
 * the current directory; a Stainless-named pointer is read with a `Migration/NotMigrated`
 * Warning, Stainless files beside a found config are a `Migration/LeftoverStainlessFile`, and
 * Stainless files with no config stop the run. A past revision falls back to the Stainless names
 * and reports nothing.
 */
export class ConfigChoiceService {
  /**
   * @param configDiagnosticService - records the findings.
   * @param stainlessFileScanService - finds the Stainless files that are still in the project.
   */
  constructor(
    private readonly configDiagnosticService: ConfigDiagnosticService,
    private readonly stainlessFileScanService: StainlessFileScanService,
  ) {}

  /**
   * Says whether `--config` names a Stainless-named file. Such a run is a project that has not moved
   * yet, so the spec and output paths of its Stainless workspace file are read with it: that is what
   * keeps it building until `stainlex init`.
   *
   * @param request - the overrides of the run.
   * @returns whether discovery reads the Stainless workspace file names too.
   */
  isStainlessConfigNamed(request: IDiscoveryRequest): boolean {
    return (
      request.configOverride !== null &&
      this.stainlessFileScanService.isStainlessFileName(request.configOverride)
    );
  }

  /**
   * Applies the discovery rules of M19 design §2.2: `--config`, then the workspace file's
   * `stainless_config`, then `stainlex.yml` in the current directory. A run that found a config
   * by the last two also reports the Stainless files still in the project.
   */
  choose(
    request: IDiscoveryRequest,
    workspaceDirectory: string,
    workspaceFile: IWorkspaceFile | null,
    collector: DiagnosticCollector,
  ): IConfigChoice {
    if (request.isHistoricalRevision === true) {
      return this.chooseHistoricalConfig(request, workspaceDirectory, workspaceFile);
    }
    const start = resolve(request.startDirectory);
    if (request.configOverride !== null) {
      const path = resolve(start, request.configOverride);
      this.assertOverrideNotMoved(path, request.configOverride);
      const pointer = workspaceFile?.stainless_config;
      const isStainlessWorkspace = basename(workspaceDirectory) !== stainlexDirectoryName;
      const stainlessPointer =
        pointer === undefined || !isStainlessWorkspace
          ? null
          : resolve(workspaceDirectory, pointer);
      this.warnOnStainlessPointer(path, start, stainlessPointer, collector);
      return { path, step: ConfigDiscoveryStep.configFlag };
    }
    const choice = this.resolveImplicitConfig(start, workspaceDirectory, workspaceFile, collector);
    // `<root>/.stainlex/workspace.json` marks a project root; a parent project may be unmigrated.
    const projectRoot = workspaceFile === null ? null : dirname(workspaceDirectory);
    this.reportLeftoverStainlessFiles(start, choice.path, projectRoot, collector);
    return choice;
  }

  /**
   * The rules for a past revision (M19 design §2.2): the same order, but the Stainless names are
   * a fallback after `stainlex.yml`, and nothing is reported, because a revision from before the
   * migration holds nothing else and is not the user's to fix.
   *
   * @throws ConfigFileNotFoundException when the revision holds no config.
   * @throws PipelineStoppedException carrying `Migration/AmbiguousConfigFile` when it holds
   *   several Stainless configs and nothing chose one.
   */
  private chooseHistoricalConfig(
    request: IDiscoveryRequest,
    workspaceDirectory: string,
    workspaceFile: IWorkspaceFile | null,
  ): IConfigChoice {
    const start = resolve(request.startDirectory);
    if (request.configOverride !== null) {
      return {
        path: this.resolveHistoricalOverride(resolve(start, request.configOverride)),
        step: ConfigDiscoveryStep.configFlag,
      };
    }
    const configFromWorkspace = workspaceFile?.stainless_config;
    if (configFromWorkspace !== undefined) {
      return {
        path: resolve(workspaceDirectory, configFromWorkspace),
        step: ConfigDiscoveryStep.workspaceStainlessConfig,
      };
    }
    const stainlexYmlPath = join(start, stainlexConfigFileName);
    if (existsSync(stainlexYmlPath)) {
      return { path: stainlexYmlPath, step: ConfigDiscoveryStep.currentDirectoryStainlexYml };
    }
    const path = this.findOnlyStainlessConfig(start);
    if (path === null) {
      throw new ConfigFileNotFoundException(toPosixPath(start));
    }
    return { path, step: ConfigDiscoveryStep.historicalStainlessConfig };
  }

  /**
   * The one Stainless config a directory holds, by the catalogue the importer reads, so a revision
   * from before the migration is read in every layout `init` moves.
   *
   * @returns the config, or `null` when there is none.
   * @throws PipelineStoppedException carrying `Migration/AmbiguousConfigFile` when there are several.
   */
  private findOnlyStainlessConfig(directory: string): string | null {
    const configs = this.stainlessFileScanService.findStainlessConfigs(directory);
    if (configs.length > 1) {
      this.stopOnAmbiguousConfig(
        directory,
        configs.map((path) => toPosixPath(relative(directory, path))),
      );
    }
    return configs[0] ?? null;
  }

  /**
   * The `--config` of a past revision. One override names the config on both sides of a diff, so
   * `api/stainlex.yml` on the head is `api/stainless.yml` on a base from before the migration, and
   * `acme.stainlex.yml` is `acme.stainless.yml`. A lone `openapi.stainless.yml` becomes
   * `stainlex.yml` too, so with no counterpart that name means the one Stainless config there.
   *
   * @returns the Stainless config the override was before the migration, else the override itself.
   */
  private resolveHistoricalOverride(path: string): string {
    if (!path.endsWith(stainlexConfigFileName) || existsSync(path)) {
      return path;
    }
    const stainlessPath = `${path.slice(0, -stainlexConfigFileName.length)}${stainlessConfigFileName}`;
    if (existsSync(stainlessPath)) {
      return stainlessPath;
    }
    const isPlainName = basename(path) === stainlexConfigFileName;
    return (isPlainName ? this.findOnlyStainlessConfig(dirname(path)) : null) ?? path;
  }

  /**
   * Stops on a `--config` that names a Stainless config `init` has moved: the usual CI step nobody
   * updated.
   *
   * @param path - the config, absolute.
   * @param configOverride - the `--config` value as the user typed it.
   * @throws ConfigFileMovedException with the option to pass, in the folder the user typed.
   */
  assertOverrideNotMoved(path: string, configOverride: string): void {
    const movedPath = existsSync(path) ? null : this.stainlessFileScanService.findMovedConfig(path);
    if (movedPath !== null) {
      const typedPath = toPosixPath(configOverride);
      const typedFolder = typedPath.slice(0, typedPath.lastIndexOf('/') + 1);
      const option = `${typedFolder}${basename(movedPath)}`;
      throw new ConfigFileMovedException(
        typedPath,
        option,
        `Pass \`--config ${option}\` (in the GitHub Action, \`config_path: ${option}\`).`,
      );
    }
  }

  /**
   * Stops on a workspace file whose `stainless_config` names a Stainless config that was moved.
   *
   * @throws ConfigFileMovedException with the value to write.
   */
  private assertPointerNotMoved(path: string, workspaceDirectory: string): void {
    const movedPath = existsSync(path) ? null : this.stainlessFileScanService.findMovedConfig(path);
    if (movedPath !== null) {
      const show = (target: string): string => toPosixPath(relative(workspaceDirectory, target));
      throw new ConfigFileMovedException(
        show(path),
        show(movedPath),
        `Set \`stainless_config\` to \`${show(movedPath)}\` in .stainlex/workspace.json.`,
      );
    }
  }

  /** Rules 2 and 3: the workspace file's `stainless_config`, else `stainlex.yml` here, else a stop. */
  private resolveImplicitConfig(
    start: string,
    workspaceDirectory: string,
    workspaceFile: IWorkspaceFile | null,
    collector: DiagnosticCollector,
  ): IConfigChoice {
    const configFromWorkspace = workspaceFile?.stainless_config;
    if (configFromWorkspace !== undefined) {
      const path = resolve(workspaceDirectory, configFromWorkspace);
      this.assertPointerNotMoved(path, workspaceDirectory);
      this.warnOnStainlessPointer(path, start, null, collector);
      return { path, step: ConfigDiscoveryStep.workspaceStainlessConfig };
    }
    const stainlexYmlPath = join(start, stainlexConfigFileName);
    if (existsSync(stainlexYmlPath)) {
      return { path: stainlexYmlPath, step: ConfigDiscoveryStep.currentDirectoryStainlexYml };
    }
    return this.stopWithoutStainlexConfig(start, collector);
  }

  /**
   * Warns when an explicit pointer names a Stainless-named file; the file is still read. A file that
   * is not there gets no warning, only the not-found error that follows.
   *
   * @param stainlessPointer - the config the Stainless workspace file names, absolute, which a plain
   *   `init` imports wherever it sits; `null` when nothing names one.
   */
  private warnOnStainlessPointer(
    path: string,
    start: string,
    stainlessPointer: string | null,
    collector: DiagnosticCollector,
  ): void {
    if (!this.stainlessFileScanService.isStainlessFileName(path) || !existsSync(path)) {
      return;
    }
    const isImportedFromStart =
      path === stainlessPointer ||
      this.stainlessFileScanService
        .findStainlessConfigs(start)
        .some((config) => resolve(config) === path);
    this.configDiagnosticService.reportNotMigratedPointer(
      collector,
      toPosixPath(relative(start, path)),
      isImportedFromStart,
    );
  }

  /** The Stainless files visible from the start directory, relative to it, POSIX, sorted. */
  private listStainlessFiles(start: string): string[] {
    return this.stainlessFileScanService
      .findStainlessFiles(start)
      .map((found) => toPosixPath(relative(start, found.path)));
  }

  /**
   * Reports the Stainless files in the project, except the one the run was pointed at.
   *
   * @param projectRoot - the root the workspace file marks, above which nothing is this project's,
   *   or `null` without a workspace file.
   */
  private reportLeftoverStainlessFiles(
    start: string,
    configPath: string,
    projectRoot: string | null,
    collector: DiagnosticCollector,
  ): void {
    const readConfigFile = toPosixPath(relative(start, configPath));
    const leftoverFiles = this.listStainlessFiles(start).filter(
      (file) =>
        file !== readConfigFile &&
        (projectRoot === null || !relative(projectRoot, resolve(start, file)).startsWith('..')),
    );
    if (leftoverFiles.length > 0) {
      this.configDiagnosticService.reportLeftoverStainlessFile(collector, leftoverFiles);
    }
  }

  /**
   * Ends a run that has no config: `Migration/NotMigrated` when Stainless files are there, else
   * the not-found stop, which lists any `*.stainlex.yml` for `--config`.
   *
   * @throws PipelineStoppedException carrying a fatal `Migration/NotMigrated`.
   * @throws ConfigFileNotFoundException when nothing is found.
   */
  private stopWithoutStainlexConfig(start: string, collector: DiagnosticCollector): never {
    const stainlessFiles = this.listStainlessFiles(start);
    if (stainlessFiles.length > 0) {
      const configFile = stainlessFiles.find((file) => !file.endsWith(workspaceFileEnding));
      this.configDiagnosticService.raiseNotMigrated(collector, stainlessFiles, configFile ?? null);
    }
    const perProjectConfigs = readdirSync(start)
      .filter((name) => name.endsWith(stainlexPerProjectConfigSuffix))
      .sort();
    throw new ConfigFileNotFoundException(toPosixPath(start), null, perProjectConfigs);
  }

  private stopOnAmbiguousConfig(directory: string, candidates: readonly string[]): never {
    throw new PipelineStoppedException({
      code: 'Migration/AmbiguousConfigFile',
      severity: DiagnosticSeverity.fatal,
      message: `${toPosixPath(directory)} holds more than one config file (${candidates.join(', ')}), and stainlex will not pick one silently.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: 'Delete all but one, or name the one to use with --config.',
    });
  }

  /**
   * Finds the config file in a directory: `stainlex.yml`, `stainless.yml` or `*.stainless.yml`
   * (F2's fallback, read identically, D5). Used by `init` and `workspace init` to see what config
   * a directory holds, and by a past revision's fallback; a working-tree run reads `stainlex.yml`
   * only.
   *
   * @param directory - an absolute directory.
   * @returns the one config file there, absolute.
   * @throws ConfigFileNotFoundException when there is none.
   * @throws PipelineStoppedException carrying a fatal `Migration/AmbiguousConfigFile` when there is
   *   more than one (P6: never pick silently).
   */
  findConfigFile(directory: string): string {
    const candidates = readdirSync(directory)
      .filter(
        (name) =>
          name === stainlexConfigFileName ||
          name === stainlessConfigFileName ||
          name.endsWith(stainlessPerProjectConfigSuffix),
      )
      .sort();
    const [onlyCandidate, ...others] = candidates;
    if (onlyCandidate === undefined) {
      throw new ConfigFileNotFoundException(toPosixPath(directory));
    }
    if (others.length > 0) {
      this.stopOnAmbiguousConfig(directory, candidates);
    }
    return join(directory, onlyCandidate);
  }
}
