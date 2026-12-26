import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import {
  type IFoundStainlessFile,
  type IJsonObject,
  isJsonObject,
  isJsonValue,
  stainlessFileCatalogue,
  type StainlessFileScanService,
  StainlessSearchScope,
  stainlexWorkspaceFileName,
  toPosixPath,
} from '@stainlex/config';
import type { GitRepositoryService } from '@stainlex/repo';

import { ImportSourceUnreadableException } from '../exceptions/import-source-unreadable.exception.js';
import type { IStainlessImportSources } from '../interfaces/i-stainless-import-sources.js';
import type { IStainlessWorkspaceSource } from '../interfaces/i-stainless-workspace-source.js';

/** The byte-order mark a file written on Windows may start with; JSON does not allow it. */
const byteOrderMark = '\uFEFF';

/**
 * Finds and reads the Stainless config-repo files one import converts, through the one
 * `stainlessFileCatalogue` (M19 design appendix §5.1).
 *
 * @remarks
 * - In the catalogue, the start-directory entries are configs and the walking-up entries are
 *   workspace files; the import reads them by that scope, never by spelling a name again.
 * - Of several workspace files, the nearest project's wins, and of two forms in one directory the
 *   catalogue's earlier one, as Stainless reads them. A workspace file of a farther project is
 *   another project's and is left alone.
 * - Finding reads no file's contents, so detection stays cheap; reading the workspace is a separate
 *   step of `plan`.
 */
export class StainlessImportSourceService {
  /**
   * @param stainlessFileScanService - the catalogue scan.
   * @param gitRepositoryService - lists the tracked files, to see the folders below.
   */
  constructor(
    private readonly stainlessFileScanService: StainlessFileScanService,
    private readonly gitRepositoryService: GitRepositoryService,
  ) {}

  /**
   * Finds the Stainless configs in the folders below a directory, which `findSources` does not look
   * in. Only files git tracks count, so a dependency's or a build's copy never does.
   *
   * @param startDirectory - the directory, absolute.
   * @returns the configs, relative to it and POSIX, in git's order; empty outside a git repository.
   * @throws GitCommandFailedException when git cannot run.
   */
  async findConfigsBelow(startDirectory: string): Promise<readonly string[]> {
    const { workingTree } = this.gitRepositoryService;
    const rootDirectory = await workingTree.findWorkTreeRoot(startDirectory);
    if (rootDirectory === null) {
      return [];
    }
    // git names the root by its real path, so the start directory is compared by its own.
    const realStart = realpathSync.native(startDirectory);
    return (await workingTree.listTrackedFiles(startDirectory))
      .filter((path) => this.stainlessFileScanService.isStainlessConfigName(path))
      .map((path) => toPosixPath(relative(realStart, join(rootDirectory, path))))
      .filter((path) => !path.startsWith('../') && existsSync(join(realStart, path)));
  }

  /**
   * Finds the Stainless files visible from a directory.
   *
   * @param startDirectory - the directory the import runs in, absolute.
   * @returns the files, or `null` when there is none.
   */
  findSources(startDirectory: string): IStainlessImportSources | null {
    const found = this.stainlessFileScanService.findStainlessFiles(startDirectory);
    if (found.length === 0) {
      return null;
    }
    const configs = found.filter(
      (file) => file.entry.searchScope === StainlessSearchScope.startDirectory,
    );
    const [workspaceFile = null, ...supersededWorkspaceFiles] = this.listNearestWorkspaceFiles(
      found.filter((file) => file.entry.searchScope === StainlessSearchScope.walkingUp),
    );
    return {
      configPaths: this.sortByCatalogue(configs).map((file) => resolve(file.path)),
      workspaceFile,
      supersededWorkspacePaths: supersededWorkspaceFiles.map((file) => resolve(file.path)),
      projectRoot:
        workspaceFile === null ? resolve(startDirectory) : this.toProjectRoot(workspaceFile),
      markerPaths: found.map((file) => resolve(file.path)),
    };
  }

  /**
   * Reads the workspace file an import follows: the Stainless one, else the project's own
   * `.stainlex/workspace.json`, else the start directory's when it names a config of the project, so
   * the pointer follows the move.
   *
   * @param sources - the files found.
   * @param startDirectory - the directory the import runs in, absolute.
   * @returns the file, or `null` when there is none.
   * @throws ImportSourceUnreadableException when the file is not a JSON object.
   */
  readProjectWorkspace(
    sources: IStainlessImportSources,
    startDirectory: string,
  ): IStainlessWorkspaceSource | null {
    const projectWorkspace =
      this.readWorkspace(sources.workspaceFile) ?? this.readStainlexWorkspace(sources.projectRoot);
    if (projectWorkspace !== null) {
      return projectWorkspace;
    }
    const startWorkspace = this.readStainlexWorkspace(startDirectory);
    const pointedPath = startWorkspace?.pointedConfigPath ?? null;
    return pointedPath !== null && sources.configPaths.includes(pointedPath)
      ? startWorkspace
      : null;
  }

  /**
   * Reads a Stainless workspace file.
   *
   * @param file - the file found, or `null` when the project has none.
   * @returns its keys, its project root, and the config its `stainless_config` names; `null` for
   *   no file.
   * @throws ImportSourceUnreadableException when the file is not a JSON object.
   */
  readWorkspace(file: IFoundStainlessFile | null): IStainlessWorkspaceSource | null {
    return file === null
      ? null
      : this.readWorkspaceAt(resolve(file.path), this.toProjectRoot(file));
  }

  /**
   * Reads the project's own `.stainlex/workspace.json`, which the import repoints when it names a
   * config the import moves (a `workspace init --config stainless.yml` pointer, design §2.3).
   *
   * @param projectRoot - the project directory, absolute.
   * @returns the file read, or `null` when there is none.
   * @throws ImportSourceUnreadableException when the file is not a JSON object.
   */
  readStainlexWorkspace(projectRoot: string): IStainlessWorkspaceSource | null {
    const path = join(projectRoot, stainlexWorkspaceFileName);
    return existsSync(path) ? this.readWorkspaceAt(path, projectRoot) : null;
  }

  /**
   * Reads one workspace file.
   *
   * @param path - the file, absolute.
   * @param projectRoot - the project it describes.
   * @returns its keys and the config its `stainless_config` names.
   * @throws ImportSourceUnreadableException when the file is not a JSON object.
   */
  private readWorkspaceAt(path: string, projectRoot: string): IStainlessWorkspaceSource {
    const content = this.parseObject(path);
    const pointer = content.stainless_config;
    return {
      path,
      projectRoot,
      content,
      pointedConfigPath: typeof pointer === 'string' ? resolve(dirname(path), pointer) : null,
    };
  }

  /**
   * Keeps the workspace files of the nearest project, in catalogue order.
   *
   * @param workspaceFiles - every workspace file found, walking up.
   * @returns the nearest project's files; the first is the one Stainless reads.
   */
  private listNearestWorkspaceFiles(
    workspaceFiles: readonly IFoundStainlessFile[],
  ): readonly IFoundStainlessFile[] {
    const nearestRoot = workspaceFiles
      .map((file) => this.toProjectRoot(file))
      .reduce((nearest, root) => (root.length > nearest.length ? root : nearest), '');
    return this.sortByCatalogue(
      workspaceFiles.filter((file) => this.toProjectRoot(file) === nearestRoot),
    );
  }

  /**
   * Orders files by their catalogue entry, keeping path order within one entry.
   *
   * @param files - files found by the scan, in path order.
   * @returns a sorted copy.
   */
  private sortByCatalogue(files: readonly IFoundStainlessFile[]): IFoundStainlessFile[] {
    return [...files].sort(
      (left, right) =>
        stainlessFileCatalogue.indexOf(left.entry) - stainlessFileCatalogue.indexOf(right.entry),
    );
  }

  /**
   * The directory a workspace file describes: the one the scan found its catalogue name in.
   *
   * @param file - the workspace file.
   * @returns the directory, absolute.
   */
  private toProjectRoot(file: IFoundStainlessFile): string {
    return file.entry.name.split('/').reduce((directory) => dirname(directory), resolve(file.path));
  }

  /**
   * Reads a file as one JSON object.
   *
   * @param path - the file.
   * @returns its keys.
   * @throws ImportSourceUnreadableException when it is not valid JSON, or not an object.
   */
  private parseObject(path: string): IJsonObject {
    let parsed: unknown;
    try {
      const text = readFileSync(path, 'utf8');
      parsed = JSON.parse(text.startsWith(byteOrderMark) ? text.slice(1) : text);
    } catch {
      throw new ImportSourceUnreadableException(toPosixPath(path), 'it is not valid JSON');
    }
    if (!isJsonValue(parsed) || !isJsonObject(parsed)) {
      throw new ImportSourceUnreadableException(toPosixPath(path), 'it is not a JSON object');
    }
    return parsed;
  }
}
