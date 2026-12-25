import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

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
  stainlexPerProjectConfigSuffix,
} from '../constants/workspace-file-names.constant.js';
import { ConfigDiscoveryStep } from '../enums/config-discovery-step.enum.js';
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
      this.warnOnStainlessPointer(path, start, collector);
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
    return {
      path: this.findConfigFile(start),
      step: ConfigDiscoveryStep.historicalStainlessConfig,
    };
  }

  /**
   * The `--config` of a past revision. One override names the config on both sides of a diff, so
   * `api/stainlex.yml` on the head is `api/stainless.yml` on a base from before the migration, and
   * `acme.stainlex.yml` is `acme.stainless.yml`.
   *
   * @returns the Stainless-named counterpart when only that exists, else the override itself.
   */
  private resolveHistoricalOverride(path: string): string {
    if (!path.endsWith(stainlexConfigFileName) || existsSync(path)) {
      return path;
    }
    const stainlessPath = `${path.slice(0, -stainlexConfigFileName.length)}${stainlessConfigFileName}`;
    return existsSync(stainlessPath) ? stainlessPath : path;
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
      this.warnOnStainlessPointer(path, start, collector);
      return { path, step: ConfigDiscoveryStep.workspaceStainlessConfig };
    }
    const stainlexYmlPath = join(start, stainlexConfigFileName);
    if (existsSync(stainlexYmlPath)) {
      return { path: stainlexYmlPath, step: ConfigDiscoveryStep.currentDirectoryStainlexYml };
    }
    return this.stopWithoutStainlexConfig(start, collector);
  }

  /** Warns when an explicit pointer names a Stainless-named file; the file is still read. */
  private warnOnStainlessPointer(
    path: string,
    start: string,
    collector: DiagnosticCollector,
  ): void {
    if (this.stainlessFileScanService.isStainlessFileName(path)) {
      this.configDiagnosticService.reportNotMigratedPointer(
        collector,
        toPosixPath(relative(start, path)),
      );
    }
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
