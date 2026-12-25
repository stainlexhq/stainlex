import {
  access,
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';
import type { IFileSystem } from '../ports/file-system.port.js';

/** The mode of an executable file: read and write for the owner, read and execute for all. */
const executableMode = 0o755;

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
}
