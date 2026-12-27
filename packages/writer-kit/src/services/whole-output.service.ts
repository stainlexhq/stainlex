import { dirname, join } from 'node:path';

import { isScriptLockFile, isScriptOutput } from '../constants/script-output.constant.js';
import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import type { IOutputPathContent } from '../interfaces/i-output-path-content.js';
import type { IPreparedOutput } from '../interfaces/i-prepared-output.js';
import type { IFileSystem } from '../ports/file-system.port.js';
import type { OwnedOutputService } from './owned-output.service.js';

/** The entry that makes a directory a Git repository or worktree: a directory, or a file. */
const gitEntryName = '.git';

/** What to do about files the build does not write, which an earlier build may have written itself (R94). */
const leftoverAdvice =
  "A build replaces everything there, and deletes no file it does not know. Delete what an earlier build of stainlex wrote, for a setting that has changed since or a part that is left out now, and build again. If any of it is yours, point the target's output_path in the workspace file at an empty or new directory.";

/**
 * Guards what an output path holds before a build that owns the whole of it swaps the directory: refuses what
 * the build does not know, and keeps the lock files of the target's scripts (P5, R90).
 */
export class WholeOutputService {
  /**
   * @param fileSystem - the file system to read and copy through.
   * @param ownedOutputService - tells the build's own files and directories from others.
   */
  constructor(
    private readonly fileSystem: IFileSystem,
    private readonly ownedOutputService: OwnedOutputService,
  ) {}

  /**
   * Refuses an output path that holds anything the given files do not include (ruling G41), except
   * what the target's own scripts left there.
   *
   * @param content - the output path, the files the build writes and the scripts' outputs.
   * @throws {OutputPathNotOwnedException} naming a `.git` entry alone, else every other entry in
   *   path order that is neither one of the files nor a directory holding one; a directory stands for
   *   what is in it. An output path that exists but cannot be listed as a directory is refused too.
   * @remarks
   * There is no ownership marker file: the build's own file set is the test, so an output path
   * written by an earlier build of the same inputs passes, and a hand-written file, a Git
   * repository or any other content stops the build before it is deleted (P5).
   */
  async assertOutputPathOwned(content: IOutputPathContent): Promise<void> {
    const { outputPath, rootPath, files, scriptOutputs } = content;
    if (!(await this.fileSystem.exists(rootPath))) {
      return;
    }
    const entries = await this.fileSystem.listEntries(rootPath).catch((error: unknown) => {
      throw new OutputPathNotOwnedException(
        outputPath,
        `something that is not a directory stainlex can list (${error instanceof Error ? error.message : String(error)})`,
      );
    });
    if (entries.some((entry) => entry.path === gitEntryName)) {
      throw new OutputPathNotOwnedException(outputPath, `'${gitEntryName}', a Git repository`);
    }
    const preparedEntryKeys = this.ownedOutputService.listEntryKeys(files);
    const foreignEntries = entries.filter(
      (entry) =>
        !preparedEntryKeys.has(this.ownedOutputService.toEntryKey(entry)) &&
        !isScriptOutput(entry, scriptOutputs),
    );
    if (foreignEntries.length > 0) {
      const foreignDirectories = new Set(
        foreignEntries.filter(({ isDirectory }) => isDirectory).map(({ path }) => path),
      );
      const names = foreignEntries
        .filter(({ path }) => !foreignDirectories.has(dirname(path)))
        .map(({ path }) => `'${path}'`);
      throw new OutputPathNotOwnedException(
        outputPath,
        `${names.join(', ')}, which this build does not write`,
        leftoverAdvice,
      );
    }
  }

  /**
   * Copies the lock files the target's scripts wrote from the output path into the staging directory, byte
   * for byte, except one the build writes itself.
   *
   * @param prepared - the prepared output, about to replace the output path.
   */
  async carryLockFiles(prepared: IPreparedOutput): Promise<void> {
    const { rootPath, temporaryPath, files, scriptOutputs } = prepared;
    if (!(await this.fileSystem.exists(rootPath))) {
      return;
    }
    const writtenPaths = new Set(files.map(({ path }) => path));
    const lockFiles = (await this.fileSystem.listEntries(rootPath)).filter(
      (entry) => !writtenPaths.has(entry.path) && isScriptLockFile(entry, scriptOutputs),
    );
    for (const { path } of lockFiles) {
      const carriedPath = join(temporaryPath, ...path.split('/'));
      await this.fileSystem.makeDirectory(dirname(carriedPath));
      await this.fileSystem.copyFile(join(rootPath, ...path.split('/')), carriedPath);
    }
  }
}
