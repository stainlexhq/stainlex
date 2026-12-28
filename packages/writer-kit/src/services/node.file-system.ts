import {
  access,
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import { FileSystemEntryKind } from '../enums/file-system-entry-kind.enum.js';
import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';
import type { IFileSystem } from '../ports/file-system.port.js';

/** The mode of an executable file: read and write for the owner, read and execute for all. */
const executableMode = 0o755;

/** The error codes of a path at which nothing exists. */
const missingPathCodes: readonly string[] = ['ENOENT', 'ENOTDIR'];

/** Reads a Node file-system error's code. */
const readErrorCode = (error: unknown): string =>
  error instanceof Error && 'code' in error ? String(error.code) : '';

/**
 * The production `IFileSystem`: a thin pass-through to `node:fs/promises`.
 *
 * @remarks
 * It adds no behaviour of its own. Keeping it this thin is what lets the output file writer's tests
 * stand in a failing file system and still trust that the real one does what the port says.
 */
export class NodeFileSystem implements IFileSystem {
  async makeDirectory(path: string): Promise<void> {
    await mkdir(path, { recursive: true });
  }

  async createExclusiveDirectory(path: string): Promise<void> {
    await mkdir(path);
  }

  async writeFile(path: string, content: string): Promise<void> {
    await writeFile(path, content, 'utf8');
  }

  async makeExecutable(path: string): Promise<void> {
    await chmod(path, executableMode);
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(from, to);
  }

  async remove(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true });
  }

  async exists(path: string): Promise<boolean> {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Lists everything below a directory, at every depth.
   *
   * @param path - the directory to list.
   * @returns every file and directory below it, with POSIX paths relative to it, in code-unit order.
   */
  async listEntries(path: string): Promise<readonly IFileSystemEntry[]> {
    const dirents = await readdir(path, { recursive: true, withFileTypes: true });
    return dirents
      .map((dirent) => ({
        path: relative(path, join(dirent.parentPath, dirent.name)).split(sep).join('/'),
        isDirectory: dirent.isDirectory(),
        isLink: dirent.isSymbolicLink(),
      }))
      .sort((left, right) => {
        if (left.path === right.path) {
          return 0;
        }
        return left.path < right.path ? -1 : 1;
      });
  }

  async readFile(path: string): Promise<string> {
    return readFile(path, 'utf8');
  }

  async copyFile(from: string, to: string): Promise<void> {
    await copyFile(from, to);
  }

  async createTemporaryDirectory(prefix: string): Promise<string> {
    return mkdtemp(join(tmpdir(), prefix));
  }

  async readEntryKind(path: string): Promise<FileSystemEntryKind | null> {
    try {
      const stats = await lstat(path);
      if (stats.isSymbolicLink()) {
        return FileSystemEntryKind.link;
      }
      return stats.isDirectory() ? FileSystemEntryKind.directory : FileSystemEntryKind.file;
    } catch (error) {
      if (missingPathCodes.includes(readErrorCode(error))) {
        return null;
      }
      throw error;
    }
  }

  async resolveRealPath(path: string): Promise<string> {
    return realpath(path);
  }

  async createFile(path: string, content: string): Promise<boolean> {
    try {
      await writeFile(path, content, { encoding: 'utf8', flag: 'wx' });
      return true;
    } catch (error) {
      if (readErrorCode(error) === 'EEXIST') {
        return false;
      }
      throw error;
    }
  }

  async removeEmptyDirectory(path: string): Promise<void> {
    await rmdir(path);
  }
}
