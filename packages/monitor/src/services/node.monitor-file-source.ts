import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import type { IMonitorFileSource } from '../ports/monitor-file-source.port.js';

/** The production adapter of the `IMonitorFileSource` port: the file system (F48, M16 appendix A.1). */
export class NodeMonitorFileSource implements IMonitorFileSource {
  /**
   * @param startDirectory - what a relative path is resolved against; the process's directory by default.
   */
  constructor(private readonly startDirectory = '.') {}

  /**
   * Lists every regular file under a directory, recursively; a symbolic link, dangling or not, is skipped.
   *
   * @param directory - the directory; a missing one throws the file system's error.
   * @returns each path as `<directory>/<relative path>` with `/`, sorted.
   */
  listFiles(directory: string): readonly string[] {
    const root = resolve(this.startDirectory, directory);
    return readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(root, join(entry.parentPath, entry.name)))
      .map((path) => path.replaceAll('\\', '/'))
      .sort()
      .map((path) => `${directory}/${path}`);
  }

  /**
   * Reads one file.
   *
   * @param path - the file's path; an absent one throws the file system's error.
   * @returns the file's bytes.
   */
  readFile(path: string): Uint8Array {
    return readFileSync(resolve(this.startDirectory, path));
  }

  /**
   * Tells whether a path exists.
   *
   * @param path - the path.
   * @returns `true` when it exists.
   */
  exists(path: string): boolean {
    return existsSync(resolve(this.startDirectory, path));
  }
}
