import type { FileSystemEntryKind } from '../enums/file-system-entry-kind.enum.js';
import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';

/**
 * The file-system operations the output file writer needs.
 *
 * @remarks
 * A port so a test can fail a write deterministically instead of relying on operating-system
 * permissions, which differ between Windows and POSIX. Every path here is an OS path; converting a
 * POSIX output path into one is the output file writer's job.
 */
export interface IFileSystem {
  /**
   * Creates a directory and any missing parents. An existing directory is not an error.
   *
   * @param path - the directory to create.
   */
  makeDirectory(path: string): Promise<void>;
  /**
   * Creates one directory that must not already exist, so a caller knows the directory is its own.
   *
   * @param path - the directory to create. Its parent must exist.
   * @throws when something already exists at the path.
   */
  createExclusiveDirectory(path: string): Promise<void>;
  /**
   * Writes a file as UTF-8, replacing any file at the path.
   *
   * @param path - the file to write. Its directory must exist.
   * @param content - the text to write.
   */
  writeFile(path: string, content: string): Promise<void>;
  /**
   * Sets a file's mode to `0o755`. Where the operating system has no executable bit (Windows) this
   * changes nothing and is not an error.
   *
   * @param path - the file to make executable. It must exist.
   */
  makeExecutable(path: string): Promise<void>;
  /**
   * Renames a file or directory.
   *
   * @param from - the existing path.
   * @param to - the new path. For a directory it must not exist, or must be empty.
   */
  rename(from: string, to: string): Promise<void>;
  /**
   * Deletes a file or directory tree. A path that does not exist is not an error.
   *
   * @param path - what to delete.
   */
  remove(path: string): Promise<void>;
  /**
   * @param path - the path to look for.
   * @returns whether a file or directory exists there.
   */
  exists(path: string): Promise<boolean>;
  /**
   * Lists everything below a directory, at every depth.
   *
   * @param path - the directory to list.
   * @returns every file and directory below it, with POSIX paths relative to it, sorted in
   *   code-unit order so the result is the same on every machine.
   */
  listEntries(path: string): Promise<readonly IFileSystemEntry[]>;
  /**
   * Reads a file as UTF-8.
   *
   * @param path - the file to read. It must exist.
   * @returns its text.
   */
  readFile(path: string): Promise<string>;
  /**
   * Copies a file's bytes, replacing any file at the destination. Works across volumes, where a
   * rename does not.
   *
   * @param from - the file to copy. It must exist.
   * @param to - the destination. Its directory must exist.
   */
  copyFile(from: string, to: string): Promise<void>;
  /**
   * Creates a new, uniquely named directory in the operating system's temp directory, never under
   * an output path.
   *
   * @param prefix - the start of the directory's name, such as `stainlex-stage-`.
   * @returns the absolute path of the new directory.
   */
  createTemporaryDirectory(prefix: string): Promise<string>;
  /**
   * Tells what a path itself is, without following a link there, unlike `exists`.
   *
   * @param path - the path to look at.
   * @returns its kind; `null` when nothing is there.
   */
  readEntryKind(path: string): Promise<FileSystemEntryKind | null>;
  /**
   * Resolves every link of a path.
   *
   * @param path - an existing path.
   * @returns the absolute path with no link left in it.
   * @throws when nothing exists there, a dangling link included.
   */
  resolveRealPath(path: string): Promise<string>;
  /**
   * Writes a new file as UTF-8, never replacing or following anything already at the path.
   *
   * @param path - the file to create. Its directory must exist.
   * @param content - the text to write.
   * @returns whether it was created; `false` when something, a dangling link included, was there.
   */
  createFile(path: string, content: string): Promise<boolean>;
  /**
   * Deletes a directory only when it is empty.
   *
   * @param path - the directory.
   * @throws when it is not empty, or is not a directory.
   */
  removeEmptyDirectory(path: string): Promise<void>;
}
