import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';

import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  PipelineStoppedException,
} from '@stainlex/diagnostics';

import { workspaceFileNames } from '../constants/workspace-file-names.constant.js';
import { ConfigDiscoveryStep } from '../enums/config-discovery-step.enum.js';
import { ConfigFileNotFoundException } from '../exceptions/config-file-not-found.exception.js';
import { OutputPathOverlapException } from '../exceptions/output-path-overlap.exception.js';
import type { IConfigChoice } from '../interfaces/i-config-choice.js';
import type { IDiscoveryRequest } from '../interfaces/i-discovery-request.js';
import type { IProtectedPath } from '../interfaces/i-protected-path.js';
import type { ITargetOutputPath } from '../interfaces/i-target-output-path.js';
import type { IWorkspace } from '../interfaces/i-workspace.js';
import type { IWorkspaceFile } from '../interfaces/i-workspace-file.js';
import { toPosixPath } from '../constants/posix-path.constant.js';
import type { ConfigDiagnosticService } from './config-diagnostic.service.js';
import type { StainlessFileScanService } from './stainless-file-scan.service.js';
import type { WorkspaceFileReaderService } from './workspace-file-reader.service.js';

/** Config file names read identically (D5), and the suffix of the per-project form. */
const configFileNames = ['stainlex.yml', 'stainless.yml'];

/** The only config file discovery reads from the current directory (M19 design §2.2 rule 3). */
const stainlexConfigFileName = 'stainlex.yml';

/** The suffix of a per-project stainlex config, which discovery never picks but `--config` can name. */
const perProjectStainlexSuffix = '.stainlex.yml';
const configFileSuffix = '.stainless.yml';

/** The spec names looked for in the current directory when nothing names a spec, in preference order. */
const fallbackSpecNames = ['openapi.yml', 'openapi.json'];

/**
 * Resolves the config file, the specs and the target output paths of one run.
 *
 * @remarks
 * Precedence (F2, first match wins): an explicit `--config` path, then the `.stainlex/workspace.json`
 * `stainless_config`, then `stainlex.yml` in the current directory. Stainless files are never read
 * by discovery: alone they stop the run with `Migration/NotMigrated`, beside a config they are a
 * `Migration/LeftoverStainlessFile`, and a pointer at one reads it with a Warning (M19 design
 * §2.2, §2.3). Every path is returned absolute and POSIX.
 */
export class WorkspaceDiscoveryService {
  /**
   * @param workspaceFileReaderService - finds and reads the workspace file.
   * @param configDiagnosticService - records the discovery findings.
   * @param stainlessFileScanService - finds the Stainless files that are still in the project.
   */
  constructor(
    private readonly workspaceFileReaderService: WorkspaceFileReaderService,
    private readonly configDiagnosticService: ConfigDiagnosticService,
    private readonly stainlessFileScanService: StainlessFileScanService,
  ) {}

  /**
   * Discovers the inputs of one run.
   *
   * @param request - where stainlex was run, the `--config` and spec overrides, and whether
   *   `--verbose` is on.
   * @param collector - the run's collector.
   * @returns the resolved workspace.
   * @throws PipelineStoppedException carrying a fatal `UserGeneratedFatalError` when the workspace
   *   file cannot be read, parsed or shaped, or a fatal `Migration/NotMigrated` when only Stainless
   *   files are found.
   * @throws ConfigFileNotFoundException when nothing is found.
   * @throws OutputPathOverlapException when an output path is, or contains, the workspace file's
   *   directory, the config file, a spec, the current directory, the home directory or a
   *   filesystem root.
   * @remarks
   * With `isVerbose`, the step that found the config file is a `Config/DiscoveryStep` Note. Without
   * it there is none, so `--fail-on note` can pass.
   */
  discover(request: IDiscoveryRequest, collector: DiagnosticCollector): IWorkspace {
    const start = resolve(request.startDirectory);
    const {
      path: workspaceFilePath,
      rootDirectory: workspaceRoot,
      file: workspaceFile,
      generatorVersion,
      generatorVersionLocation,
    } = this.workspaceFileReaderService.read(start, collector);
    // Paths in a workspace file are relative to the file itself (S14).
    const workspaceDirectory = workspaceFilePath === null ? start : dirname(workspaceFilePath);
    const rootDirectory = workspaceRoot ?? start;
    const configChoice = this.chooseConfig(request, workspaceDirectory, workspaceFile, collector);
    this.noteDiscoveryStep(request, rootDirectory, configChoice, collector);
    const workspace: IWorkspace = {
      rootDirectory: toPosixPath(rootDirectory),
      workspaceFilePath,
      projectName: workspaceFile?.project ?? null,
      specPaths: this.resolveSpecPaths(
        start,
        request.specOverrides,
        workspaceDirectory,
        workspaceFile,
      ),
      configPath: toPosixPath(configChoice.path),
      discoveryStep: configChoice.step,
      targetOutputPaths: this.resolveTargetOutputPaths(workspaceDirectory, workspaceFile),
      generatorVersion,
      generatorVersionLocation,
    };
    this.assertOutputPathsApart(workspace, start);
    return workspace;
  }

  /**
   * Refuses an output path that is, or contains, a path a build must never replace (ruling G41).
   *
   * @param workspace - the workspace whose output paths are checked: one discovery resolved, or
   *   one `workspace init` is about to write.
   * @param startDirectory - where stainlex was run, absolute.
   * @throws OutputPathOverlapException naming the first protected path an output path overlaps:
   *   widest first, the home directory, the current directory, the workspace file's directory
   *   (the current directory when there is no workspace file), the config file and each spec, so
   *   an output path overlapping several is named by the one that says most. A filesystem root is
   *   added per output path.
   * @remarks
   * A build swaps a whole directory into the output path, so an output path of `.`, of the
   * project, or of a parent of the spec would delete them. Being *inside* one of these is normal
   * (`./sdks/typescript` sits inside the current directory) and is not refused. Paths are compared
   * as real paths, so a symbolic link or `..` cannot hide an overlap, and without case on Windows,
   * whose file system ignores it. The output's own contents are the output file writer's check.
   */
  assertOutputPathsApart(workspace: IWorkspace, startDirectory: string): void {
    const workspaceDirectory =
      workspace.workspaceFilePath === null ? startDirectory : dirname(workspace.workspaceFilePath);
    const protectedPaths: readonly IProtectedPath[] = [
      { description: 'the home directory', path: homedir() },
      { description: 'the current directory', path: startDirectory },
      { description: "the workspace file's directory", path: workspaceDirectory },
      { description: 'the config file', path: workspace.configPath },
      ...workspace.specPaths.map((path) => ({ description: 'the spec', path })),
    ];
    for (const targetOutputPath of workspace.targetOutputPaths) {
      const overlapped = this.findOverlappedPath(targetOutputPath, protectedPaths);
      if (overlapped !== undefined) {
        const overlappedPath = toPosixPath(overlapped.path);
        throw new OutputPathOverlapException(
          targetOutputPath.target,
          targetOutputPath.outputPath,
          `which is or contains ${overlapped.description} ${overlappedPath}`,
          [overlappedPath],
        );
      }
    }
  }

  /**
   * Finds the config file in a directory: `stainlex.yml`, `stainless.yml` or `*.stainless.yml`
   * (F2's fallback, read identically, D5).
   *
   * @param directory - an absolute directory.
   * @returns the one config file there, absolute.
   * @throws ConfigFileNotFoundException when there is none.
   * @throws PipelineStoppedException carrying a fatal `Migration/AmbiguousConfigFile` when there is
   *   more than one (P6: never pick silently).
   */
  findConfigFile(directory: string): string {
    const candidates = readdirSync(directory)
      .filter((name) => configFileNames.includes(name) || name.endsWith(configFileSuffix))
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

  /**
   * Finds the spec in a directory when nothing names one: `openapi.yml`, else `openapi.json` (F2's
   * fallback).
   *
   * @param directory - an absolute directory.
   * @returns the spec, absolute and POSIX, or `null` when neither file exists.
   */
  findFallbackSpecPath(directory: string): string | null {
    const specPath = fallbackSpecNames
      .map((name) => join(directory, name))
      .find((candidate) => existsSync(candidate));
    return specPath === undefined ? null : toPosixPath(specPath);
  }

  /**
   * Every file whose change can change what discovery finds, for `lint --watch` to watch before a
   * run has told it more: the `--config` and `--spec` paths, F2's fallback spec and config names
   * in the start directory (and each `*.stainless.yml` there now), and each workspace file name in
   * every directory the workspace file search looks in.
   *
   * @param request - where stainlex was run, and the `--config` and `--spec` overrides.
   * @returns absolute POSIX paths, in that order. Most do not exist; a watcher sees them appear.
   * @remarks
   * Names, never the start directory itself: a directory watch would also report the access-time
   * changes reading `.stainless/` causes on Windows, and every run would start another.
   */
  listCandidatePaths(request: IDiscoveryRequest): string[] {
    const start = resolve(request.startDirectory);
    const overrides = [
      ...(request.configOverride === null ? [] : [request.configOverride]),
      ...request.specOverrides,
    ].map((path) => resolve(start, path));
    const perProjectConfigs = readdirSync(start)
      .filter((name) => name.endsWith(configFileSuffix))
      .sort();
    const fallbackFiles = [...fallbackSpecNames, ...configFileNames, ...perProjectConfigs].map(
      (name) => join(start, name),
    );
    const workspaceFileCandidates = this.workspaceFileReaderService
      .listSearchedDirectories(start)
      .flatMap((directory) => workspaceFileNames.map((name) => join(directory, name)));
    return [...overrides, ...fallbackFiles, ...workspaceFileCandidates].map((path) =>
      toPosixPath(path),
    );
  }

  /**
   * Finds the first protected path an output path is, or contains.
   *
   * @param targetOutputPath - the target and its output path.
   * @param protectedPaths - the paths it must not be or contain; a filesystem root is added.
   * @returns the protected path it overlaps, or `undefined` when it overlaps none.
   * @throws OutputPathOverlapException when the operating system refuses to resolve a real path
   *   (no permission, a link loop): an output path that cannot be checked is not written to, and the
   *   paths are the user's input, so this is not a stainlex fault.
   */
  private findOverlappedPath(
    targetOutputPath: ITargetOutputPath,
    protectedPaths: readonly IProtectedPath[],
  ): IProtectedPath | undefined {
    try {
      const outputRealPath = this.resolveRealPath(targetOutputPath.outputPath);
      return [
        { description: 'a filesystem root', path: parse(outputRealPath).root },
        ...protectedPaths,
      ].find((candidate) =>
        this.isSameOrInside(this.resolveRealPath(candidate.path), outputRealPath),
      );
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error)) {
        throw error;
      }
      throw new OutputPathOverlapException(
        targetOutputPath.target,
        targetOutputPath.outputPath,
        `which cannot be checked against the run's inputs, because a real path cannot be resolved (${error.message})`,
      );
    }
  }

  /**
   * Resolves symbolic links in the part of a path that exists, because an output path usually
   * does not exist yet.
   *
   * @param path - an absolute path.
   * @returns the real path of its nearest existing ancestor, with the rest appended, lower-cased on
   *   Windows.
   */
  private resolveRealPath(path: string): string {
    const absolutePath = resolve(path);
    const parent = dirname(absolutePath);
    let realPath = absolutePath;
    if (existsSync(absolutePath)) {
      realPath = realpathSync.native(absolutePath);
    } else if (parent !== absolutePath) {
      realPath = join(this.resolveRealPath(parent), basename(absolutePath));
    }
    return process.platform === 'win32' ? realPath.toLowerCase() : realPath;
  }

  /**
   * @param path - a real path.
   * @param directory - a real path.
   * @returns whether `path` is `directory` or lies inside it.
   */
  private isSameOrInside(path: string, directory: string): boolean {
    const relativePath = relative(directory, path);
    return (
      relativePath === '' ||
      (relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath))
    );
  }

  /** Records the step that found the config when `--verbose` is on, so a quiet run has no Note. */
  private noteDiscoveryStep(
    request: IDiscoveryRequest,
    rootDirectory: string,
    configChoice: IConfigChoice,
    collector: DiagnosticCollector,
  ): void {
    if (request.isVerbose) {
      this.configDiagnosticService.reportDiscoveryStep(
        collector,
        configChoice.step,
        toPosixPath(relative(rootDirectory, configChoice.path)),
      );
    }
  }

  /**
   * Applies the discovery rules of M19 design §2.2: `--config`, then the workspace file's
   * `stainless_config`, then `stainlex.yml` in the current directory. A run that found a config
   * by the last two also reports the Stainless files still in the project.
   */
  private chooseConfig(
    request: IDiscoveryRequest,
    workspaceDirectory: string,
    workspaceFile: IWorkspaceFile | null,
    collector: DiagnosticCollector,
  ): IConfigChoice {
    const start = resolve(request.startDirectory);
    if (request.configOverride !== null) {
      const path = resolve(start, request.configOverride);
      this.warnOnStainlessPointer(path, start, collector);
      return { path, step: ConfigDiscoveryStep.configFlag };
    }
    const choice = this.resolveImplicitConfig(start, workspaceDirectory, workspaceFile, collector);
    this.reportLeftoverStainlessFiles(start, choice.path, collector);
    return choice;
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

  /** Reports the Stainless files in the project, except the one the run was pointed at. */
  private reportLeftoverStainlessFiles(
    start: string,
    configPath: string,
    collector: DiagnosticCollector,
  ): void {
    const leftoverFiles = this.stainlessFileScanService
      .findStainlessFiles(start)
      .map((found) => found.path)
      .filter((path) => path !== toPosixPath(configPath))
      .map((path) => toPosixPath(relative(start, path)));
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
    const stainlessFiles = this.stainlessFileScanService
      .findStainlessFiles(start)
      .map((found) => toPosixPath(relative(start, found.path)));
    if (stainlessFiles.length > 0) {
      const configFile = stainlessFiles.find((file) => !file.endsWith('workspace.json'));
      this.configDiagnosticService.raiseNotMigrated(collector, stainlessFiles, configFile ?? null);
    }
    const perProjectConfigs = readdirSync(start)
      .filter((name) => name.endsWith(perProjectStainlexSuffix))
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

  private resolveSpecPaths(
    start: string,
    specOverrides: readonly string[],
    workspaceDirectory: string,
    workspaceFile: IWorkspaceFile | null,
  ): readonly string[] {
    if (specOverrides.length > 0) {
      return specOverrides.map((specPath) => toPosixPath(resolve(start, specPath)));
    }
    const specFromWorkspace = workspaceFile?.openapi_spec;
    if (specFromWorkspace !== undefined) {
      return [toPosixPath(resolve(workspaceDirectory, specFromWorkspace))];
    }
    const fallbackSpecPath = this.findFallbackSpecPath(start);
    return fallbackSpecPath === null ? [] : [fallbackSpecPath];
  }

  private resolveTargetOutputPaths(
    workspaceDirectory: string,
    workspaceFile: IWorkspaceFile | null,
  ): readonly ITargetOutputPath[] {
    return Object.entries(workspaceFile?.targets ?? {}).flatMap(([target, settings]) =>
      settings.output_path === undefined
        ? []
        : [
            {
              target,
              outputPath: toPosixPath(resolve(workspaceDirectory, settings.output_path)),
            },
          ],
    );
  }
}
