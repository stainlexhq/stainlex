import { existsSync, mkdirSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import {
  stainlexDirectoryName,
  stainlexGitignoreText,
  stainlexWorkspaceFileName,
  workspaceFileNames,
} from '../constants/workspace-file-names.constant.js';
import { ConfigDiscoveryStep } from '../enums/config-discovery-step.enum.js';
import { ConfigFileNotFoundException } from '../exceptions/config-file-not-found.exception.js';
import { SpecFileNotFoundException } from '../exceptions/spec-file-not-found.exception.js';
import { TooManyWorkspaceSpecsException } from '../exceptions/too-many-workspace-specs.exception.js';
import { WorkspaceFileExistsException } from '../exceptions/workspace-file-exists.exception.js';
import { WorkspaceFileWriteFailedException } from '../exceptions/workspace-file-write-failed.exception.js';
import type { IWorkspace } from '../interfaces/i-workspace.js';
import type { IWorkspaceFile } from '../interfaces/i-workspace-file.js';
import type { IWorkspaceInitRequest } from '../interfaces/i-workspace-init-request.js';
import { toPosixPath } from '../constants/posix-path.constant.js';
import type { WorkspaceDiscoveryService } from './workspace-discovery.service.js';

/**
 * The refusals to hard-link that mean the file system has no hard links (FAT, exFAT, some network
 * or bind mounts) rather than a refusal of the place. `EPERM` is ambiguous; a direct write that is
 * truly not permitted then fails on its own and is reported.
 */
const noHardLinkCodes: readonly string[] = ['EPERM', 'ENOTSUP', 'ENOSYS', 'EXDEV'];

/** The operating system's refusals to create a file that are about the place, not about stainlex. */
const refusalCodes: readonly string[] = [
  'EACCES',
  'EPERM',
  'EEXIST',
  'ENOTDIR',
  'EROFS',
  'ENOTSUP',
];

/**
 * Writes `.stainlex/workspace.json` for `workspace init` (F2, F42).
 *
 * @remarks
 * - It never overwrites. Any workspace file already in the directory is refused first.
 * - A named spec or config must exist (M68). With none named, they default to F2's fallback
 *   files, found by discovery's own search, and the output paths pass discovery's overlap guard.
 *   So the file says what discovery would have found, and discovery reads it back unchanged.
 * - The write never overwrites, and is atomic where the file system has hard links: the whole file
 *   is written to a temporary file beside it, then hard-linked to its name, which fails if a file
 *   appeared there meanwhile. Without hard links it is an exclusive direct write. The temporary
 *   file is always removed, and `.stainlex/` too, best effort, when this run created it and the
 *   write failed.
 * - It then writes `.stainlex/.gitignore` when there is none, so the directory's other files stay
 *   out of git while `workspace.json` is kept (M19 design §2.3a). An existing `.gitignore` is the
 *   user's and is never touched.
 * - Every path in the file is relative to the file and POSIX-separated (S14, ruling G31). Keys are
 *   written in the order S14 documents them, two-space indented with a final LF (P3).
 */
export class WorkspaceFileWriterService {
  /**
   * @param workspaceDiscoveryService - the fallback search, the overlap guard and the POSIX
   *   spelling of a path.
   * @param linkFile - creates a hard link, failing when the new path exists: `fs.linkSync` in
   *   production, a refusing stand-in in specs.
   */
  constructor(
    private readonly workspaceDiscoveryService: WorkspaceDiscoveryService,
    private readonly linkFile: (existingPath: string, newPath: string) => void,
  ) {}

  /**
   * Writes the workspace file.
   *
   * @param request - the directory, and the spec, config and output paths to name.
   * @returns the workspace the file describes, every path absolute and POSIX, as discovery would
   *   return it.
   * @throws WorkspaceFileExistsException when the directory already holds a workspace file.
   * @throws TooManyWorkspaceSpecsException when more than one spec is given.
   * @throws SpecFileNotFoundException when the named spec does not exist.
   * @throws ConfigFileNotFoundException when the named config does not exist, or none is named
   *   and the directory holds none.
   * @throws PipelineStoppedException carrying `Migration/AmbiguousConfigFile` when no config is
   *   named and the directory holds several.
   * @throws OutputPathOverlapException when an output path is, or contains, the project or one of
   *   its inputs.
   * @throws WorkspaceFileWriteFailedException when the operating system refuses the write.
   */
  write(request: IWorkspaceInitRequest): IWorkspace {
    const directory = resolve(request.directory);
    this.assertNoWorkspaceFile(directory);
    const workspaceFilePath = join(directory, stainlexWorkspaceFileName);
    const workspace: IWorkspace = {
      rootDirectory: toPosixPath(directory),
      workspaceFilePath: toPosixPath(workspaceFilePath),
      projectName: null,
      specPaths: this.resolveSpecPaths(directory, request.specPaths),
      configPath: toPosixPath(this.resolveConfigPath(directory, request.configPath)),
      // The file just written names the config, so this is the step a later discovery reports.
      discoveryStep: ConfigDiscoveryStep.workspaceStainlessConfig,
      targetOutputPaths: request.targetOutputPaths.map((targetOutputPath) => ({
        target: targetOutputPath.target,
        outputPath: toPosixPath(resolve(directory, targetOutputPath.outputPath)),
      })),
      generatorVersion: null,
      generatorVersionLocation: null,
    };
    this.workspaceDiscoveryService.assertOutputPathsApart(workspace, directory);
    const workspaceFile = this.toWorkspaceFile(workspace, dirname(workspaceFilePath));
    const hadStainlexDirectory = existsSync(join(directory, stainlexDirectoryName));
    this.createFile(workspaceFilePath, `${JSON.stringify(workspaceFile, null, 2)}\n`);
    this.createGitignoreOrUndo(
      join(directory, stainlexDirectoryName),
      workspaceFilePath,
      hadStainlexDirectory,
    );
    return workspace;
  }

  /**
   * Writes the `.stainlex/` ignore file unless one is there. When that write fails, the workspace
   * file just written is removed too, and `.stainlex/` when this run created it, so a retry is not
   * refused as `workspaceFileExists` by a half-finished run.
   *
   * @throws WorkspaceFileWriteFailedException when the operating system refuses.
   */
  private createGitignoreOrUndo(
    stainlexDirectory: string,
    workspaceFilePath: string,
    hadStainlexDirectory: boolean,
  ): void {
    const gitignorePath = join(stainlexDirectory, '.gitignore');
    try {
      writeFileSync(gitignorePath, stainlexGitignoreText, { flag: 'wx' });
    } catch (error) {
      if (this.readErrorCode(error) === 'EEXIST') {
        return;
      }
      this.removeQuietly(gitignorePath);
      this.removeQuietly(workspaceFilePath);
      this.removeCreatedDirectory(hadStainlexDirectory ? undefined : stainlexDirectory);
      this.rethrowAsWriteFailure(error, gitignorePath);
    }
  }

  /**
   * @throws WorkspaceFileExistsException naming the first workspace file in the directory.
   */
  private assertNoWorkspaceFile(directory: string): void {
    const existingPath = workspaceFileNames
      .map((name) => join(directory, name))
      .find((candidate) => existsSync(candidate));
    if (existingPath !== undefined) {
      throw new WorkspaceFileExistsException(toPosixPath(existingPath));
    }
  }

  /**
   * The named spec, or F2's fallback spec, or none.
   *
   * @throws TooManyWorkspaceSpecsException when more than one spec is named.
   * @throws SpecFileNotFoundException when the named spec is not a file.
   */
  private resolveSpecPaths(directory: string, specPaths: readonly string[]): readonly string[] {
    const [specPath, ...others] = specPaths;
    if (others.length > 0) {
      throw new TooManyWorkspaceSpecsException(specPaths.length);
    }
    if (specPath === undefined) {
      const fallbackSpecPath = this.workspaceDiscoveryService.findFallbackSpecPath(directory);
      return fallbackSpecPath === null ? [] : [fallbackSpecPath];
    }
    const namedSpecPath = resolve(directory, specPath);
    if (!this.isFile(namedSpecPath)) {
      throw new SpecFileNotFoundException(toPosixPath(namedSpecPath), true);
    }
    return [toPosixPath(namedSpecPath)];
  }

  /**
   * The named config, or F2's fallback config file.
   *
   * @throws ConfigFileNotFoundException when the named config is not a file, or there is none.
   * @throws ConfigFileMovedException when it is a Stainless config that `init` moved.
   */
  private resolveConfigPath(directory: string, configPath: string | null): string {
    if (configPath === null) {
      return this.workspaceDiscoveryService.findConfigFile(directory);
    }
    const namedConfigPath = resolve(directory, configPath);
    if (!this.isFile(namedConfigPath)) {
      this.workspaceDiscoveryService.assertOverrideNotMoved(namedConfigPath, configPath);
      throw new ConfigFileNotFoundException(toPosixPath(namedConfigPath));
    }
    return namedConfigPath;
  }

  /**
   * The file's keys, each path relative to the file's directory. `openapi_spec` is left out when
   * there is no spec, and `targets` when there is no output path.
   */
  private toWorkspaceFile(workspace: IWorkspace, fileDirectory: string): IWorkspaceFile {
    const [specPath] = workspace.specPaths;
    const toFileRelative = (path: string): string => toPosixPath(relative(fileDirectory, path));
    const workspaceFile: IWorkspaceFile = {};
    if (specPath !== undefined) {
      workspaceFile.openapi_spec = toFileRelative(specPath);
    }
    workspaceFile.stainless_config = toFileRelative(workspace.configPath);
    if (workspace.targetOutputPaths.length > 0) {
      workspaceFile.targets = Object.fromEntries(
        workspace.targetOutputPaths.map((targetOutputPath) => [
          targetOutputPath.target,
          { output_path: toFileRelative(targetOutputPath.outputPath) },
        ]),
      );
    }
    return workspaceFile;
  }

  /**
   * Creates the file atomically, refusing one that already exists, and leaves nothing behind when
   * it cannot.
   *
   * @throws WorkspaceFileExistsException when the file appeared after the check.
   * @throws WorkspaceFileWriteFailedException when the operating system refuses.
   */
  private createFile(path: string, text: string): void {
    const fileDirectory = dirname(path);
    const createdDirectory = this.createDirectory(fileDirectory);
    // The process id keeps two concurrent runs apart without randomness, which only IRandom gives.
    const temporaryPath = join(fileDirectory, `.workspace.json.${process.pid}.tmp`);
    try {
      rmSync(temporaryPath, { force: true });
      writeFileSync(temporaryPath, text, { flag: 'wx' });
      this.linkOrWriteDirectly(temporaryPath, path, text);
    } catch (error) {
      this.removeQuietly(temporaryPath);
      this.removeCreatedDirectory(createdDirectory);
      if (this.readErrorCode(error) === 'EEXIST') {
        throw new WorkspaceFileExistsException(toPosixPath(path));
      }
      this.rethrowAsWriteFailure(error, path);
    }
    rmSync(temporaryPath, { force: true });
  }

  /**
   * Hard-links the complete temporary file to its name, which fails if a file is there. A file
   * system without hard links (FAT, exFAT, some network or bind mounts) gets an exclusive direct
   * write instead: still never an overwrite, but not atomic.
   */
  private linkOrWriteDirectly(temporaryPath: string, path: string, text: string): void {
    try {
      this.linkFile(temporaryPath, path);
    } catch (error) {
      const code = this.readErrorCode(error);
      if (code === null || !noHardLinkCodes.includes(code)) {
        throw error;
      }
      this.writeDirectly(path, text);
    }
  }

  /**
   * Writes the file directly, never over an existing one. A write that fails after creating the
   * file would leave it truncated, blocking the next `init`, so the file it created is removed;
   * a file that was already there (`EEXIST`) is someone else's and is kept.
   */
  private writeDirectly(path: string, text: string): void {
    try {
      writeFileSync(path, text, { flag: 'wx' });
    } catch (error) {
      if (this.readErrorCode(error) !== 'EEXIST') {
        this.removeQuietly(path);
      }
      throw error;
    }
  }

  /**
   * Removes a file this run wrote, best effort: on Windows an antivirus lock can refuse it, and the
   * failure being reported matters more than the cleanup.
   */
  private removeQuietly(path: string): void {
    try {
      rmSync(path, { force: true });
    } catch {
      // Locked or already gone: the file is left as it is.
    }
  }

  /**
   * Removes `.stainlex/` when this run created it, best effort: it may hold a file a concurrent
   * run wrote, and the failure being reported matters more than the cleanup.
   */
  private removeCreatedDirectory(createdDirectory: string | undefined): void {
    if (createdDirectory === undefined) {
      return;
    }
    try {
      rmdirSync(createdDirectory);
    } catch {
      // Not empty or already gone: the directory is left as it is.
    }
  }

  /**
   * Creates the file's directory.
   *
   * @returns the first directory this call created, or `undefined` when it existed.
   * @throws WorkspaceFileWriteFailedException when the operating system refuses.
   */
  private createDirectory(directory: string): string | undefined {
    try {
      return mkdirSync(directory, { recursive: true });
    } catch (error) {
      return this.rethrowAsWriteFailure(error, directory);
    }
  }

  /**
   * @throws WorkspaceFileWriteFailedException for an operating-system refusal about the place;
   *   anything else unchanged, as an internal fault.
   */
  private rethrowAsWriteFailure(error: unknown, path: string): never {
    const code = this.readErrorCode(error);
    if (code !== null && refusalCodes.includes(code)) {
      throw new WorkspaceFileWriteFailedException(toPosixPath(path), code);
    }
    throw error;
  }

  /** The Node system error code of a thrown value, or `null` when it has none. */
  private readErrorCode(error: unknown): string | null {
    return error instanceof Error && 'code' in error && typeof error.code === 'string'
      ? error.code
      : null;
  }

  private isFile(path: string): boolean {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  }
}
