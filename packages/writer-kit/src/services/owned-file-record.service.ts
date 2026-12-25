import { createHash } from 'node:crypto';
import { join, posix } from 'node:path';

import { ownedFileRecordName } from '../constants/owned-file-record.constant.js';
import { toLfText } from '../constants/output-text.constant.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IOutputLocation } from '../interfaces/i-output-location.js';
import type { IOwnedFileRecord } from '../interfaces/i-owned-file-record.js';
import type { IOwnedFileRecordEntry } from '../interfaces/i-owned-file-record-entry.js';
import type { IFileSystem } from '../ports/file-system.port.js';

/**
 * Writes and reads the record of the files a build wrote under an owned prefix (ruling R38, M20 task
 * 1542): how the next build tells its own leftover from the user's file.
 *
 * @remarks
 * - Hashes are over the text with LF line endings, so a checkout with `core.autocrlf` still matches.
 * - The record is a tracked file anyone can edit, so it is never a list of paths to act on. It only
 *   answers whether a file already found under the prefix is one stainlex wrote, and an entry that is
 *   not a plain path under the prefix is ignored.
 */
export class OwnedFileRecordService {
  /**
   * @param fileSystem - the file system to read through.
   */
  constructor(private readonly fileSystem: IFileSystem) {}

  /**
   * Names an owned prefix's record.
   *
   * @param ownedPath - the owned prefix.
   * @returns the record's POSIX path, relative to the output root.
   */
  toRecordPath(ownedPath: string): string {
    return `${ownedPath}${ownedFileRecordName}`;
  }

  /**
   * Builds an owned prefix's record.
   *
   * @param ownedPath - the owned prefix.
   * @param files - the build's normalised files, in path order.
   * @returns the record's file; the same bytes for the same files.
   */
  buildRecord(ownedPath: string, files: readonly IOutputFile[]): IOutputFile {
    const entries = files
      .filter(({ path }) => path.startsWith(ownedPath))
      .map(({ path, content }): IOwnedFileRecordEntry => ({
        path: path.slice(ownedPath.length),
        hash: this.hashText(content),
      }));
    return {
      path: this.toRecordPath(ownedPath),
      content: `${JSON.stringify({ files: entries }, null, 2)}\n`,
    };
  }

  /**
   * Tells whether an owned prefix has a record. It is written last, so a prefix without one was never
   * finished by a build.
   *
   * @param location - the output path.
   * @param ownedPath - the owned prefix.
   * @returns whether anything is at the record's path.
   */
  async hasRecord({ rootPath }: IOutputLocation, ownedPath: string): Promise<boolean> {
    const recordPath = join(rootPath, ...this.toRecordPath(ownedPath).split('/'));
    return (await this.fileSystem.readEntryKind(recordPath)) !== null;
  }

  /**
   * Reads an owned prefix's record.
   *
   * @param location - the output path.
   * @param ownedPath - the owned prefix, already checked to hold no link.
   * @returns the hashes it lists; none, and `isUnreadable`, when it is a directory, cannot be opened or
   *   is not of the record's shape, as after a Git merge conflict.
   */
  async readRecord(location: IOutputLocation, ownedPath: string): Promise<IOwnedFileRecord> {
    if (!(await this.hasRecord(location, ownedPath))) {
      return { hashes: new Map(), isUnreadable: false };
    }
    const recordPath = join(location.rootPath, ...this.toRecordPath(ownedPath).split('/'));
    const text = await this.fileSystem.readFile(recordPath).catch(() => null);
    const entries = text === null ? null : this.parseEntries(text);
    const plainEntries = (entries ?? []).filter(({ path }) => this.isPlainPath(path));
    return {
      hashes: new Map(
        plainEntries.map(({ path, hash }): [string, string] => [`${ownedPath}${path}`, hash]),
      ),
      isUnreadable: entries === null,
    };
  }

  /**
   * Finds a file's recorded hash.
   *
   * @param hashes - the hashes an owned prefix's record lists.
   * @param path - the file's POSIX path, relative to the output root, as it is on disk.
   * @returns the hash; `null` for a file the record does not list. A path that differs only in case
   *   counts as listed, because Git keeps a file's old spelling on a case-insensitive disk.
   */
  findHash(hashes: ReadonlyMap<string, string>, path: string): string | null {
    const foldedPath = path.toLowerCase();
    const foldedEntry = [...hashes].find(([listedPath]) => listedPath.toLowerCase() === foldedPath);
    return hashes.get(path) ?? foldedEntry?.[1] ?? null;
  }

  /**
   * Hashes a text whatever its line endings.
   *
   * @param text - the text.
   * @returns its SHA-256 with LF line endings, in hex.
   */
  hashText(text: string): string {
    return createHash('sha256').update(toLfText(text)).digest('hex');
  }

  /** Parses a record's text; `null` when it is not JSON of the record's shape. */
  private parseEntries(text: string): readonly IOwnedFileRecordEntry[] | null {
    let record: unknown;
    try {
      record = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof record !== 'object' || record === null || !('files' in record)) {
      return null;
    }
    if (!Array.isArray(record.files)) {
      return null;
    }
    const entries: readonly unknown[] = record.files;
    return entries.every((entry) => this.isEntry(entry)) ? entries : null;
  }

  private isEntry(entry: unknown): entry is IOwnedFileRecordEntry {
    return (
      typeof entry === 'object' &&
      entry !== null &&
      'path' in entry &&
      typeof entry.path === 'string' &&
      'hash' in entry &&
      typeof entry.hash === 'string'
    );
  }

  /** Tells whether an entry's path is a normalised relative path that stays under the prefix. */
  private isPlainPath(path: string): boolean {
    const isRelative = !posix.isAbsolute(path) && !/^[A-Za-z]:|\\/.test(path);
    const staysUnder = path !== '' && path !== '..' && !path.startsWith('../');
    return isRelative && staysUnder && posix.normalize(path) === path;
  }
}
