import { join } from 'node:path';

import { ownedFileRecordName } from '../constants/owned-file-record.constant.js';
import { toLfText } from '../constants/output-text.constant.js';
import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IOutputLocation } from '../interfaces/i-output-location.js';
import type { IFileSystem } from '../ports/file-system.port.js';
import type { OwnedFileRecordService } from './owned-file-record.service.js';

/**
 * Refuses to touch an owned prefix that holds a file that may be the user's work (P5, rulings G41 and
 * R38).
 *
 * @remarks
 * - A file is stainlex's only when it already has the text about to be written, or when the record
 *   lists it with the hash of its text. Without a record nothing is listed, so deleting the record
 *   never lets a build overwrite an edit.
 * - One refusal names every blocking file, because a formatter run changes them all, and keeps the
 *   ones stainlex did not write apart: its way out deletes the folder, which must cost the user nothing.
 */
export class OwnedPrefixCheckService {
  /**
   * @param fileSystem - the file system to read through.
   * @param ownedFileRecordService - reads the record.
   */
  constructor(
    private readonly fileSystem: IFileSystem,
    private readonly ownedFileRecordService: OwnedFileRecordService,
  ) {}

  /**
   * Checks every file under one owned prefix.
   *
   * @param location - the output path.
   * @param ownedPath - the owned prefix.
   * @param entries - what the prefix holds, with no link.
   * @param ownedFiles - the files the build writes under any prefix.
   * @throws {OutputPathNotOwnedException} naming every file that is not known to be stainlex's, and
   *   a record that cannot be read.
   */
  async assertFilesOwned(
    location: IOutputLocation,
    ownedPath: string,
    entries: readonly IFileSystemEntry[],
    ownedFiles: readonly IOutputFile[],
  ): Promise<void> {
    const recordPath = this.ownedFileRecordService.toRecordPath(ownedPath);
    const record = await this.ownedFileRecordService.readRecord(location, ownedPath);
    const contentByPath = new Map(ownedFiles.map(({ path, content }) => [path, content]));
    const changedPaths: string[] = [];
    const foreignPaths: string[] = [];
    for (const { path } of entries.filter((entry) => !entry.isDirectory)) {
      const content = contentByPath.get(path);
      const listedHash = this.ownedFileRecordService.findHash(record.hashes, path);
      if (
        path !== recordPath &&
        !(await this.isStainlexText(location, path, content, listedHash))
      ) {
        const isKnownPath = listedHash !== null || content !== undefined;
        (isKnownPath ? changedPaths : foreignPaths).push(path);
      }
    }
    const problems = [
      ...(record.isUnreadable
        ? [`'${recordPath}', which is not a file record stainlex can read`]
        : []),
      ...this.describeChanged(changedPaths),
      ...this.describeForeign(foreignPaths),
    ];
    if (problems.length > 0) {
      throw new OutputPathNotOwnedException(
        location.outputPath,
        problems.join('; '),
        this.describeWayOut(ownedPath, record.scaffoldPaths.length > 0),
      );
    }
  }

  /**
   * Says what to do about a refusal. The record is kept where it lists scaffold files: without it, the
   * ones the user deleted would come back (ruling R64).
   */
  private describeWayOut(ownedPath: string, isRecordKept: boolean): string {
    const deletion = isRecordKept
      ? `delete everything in '${ownedPath}' except '${ownedFileRecordName}'`
      : `delete '${ownedPath}'`;
    return `stainlex rebuilds '${ownedPath}' from scratch. Copy out any change you want to keep, move your own files somewhere else, ${deletion} and build again. If a formatter changed the files, exclude '${ownedPath}' from it first.`;
  }

  /** Tells whether a file has the text about to be written, or the text the record lists. */
  private async isStainlexText(
    { rootPath }: IOutputLocation,
    path: string,
    content: string | undefined,
    listedHash: string | null,
  ): Promise<boolean> {
    const text = await this.fileSystem
      .readFile(join(rootPath, ...path.split('/')))
      .catch(() => null);
    return (
      text !== null &&
      (toLfText(text) === content || this.ownedFileRecordService.hashText(text) === listedHash)
    );
  }

  private describeChanged(paths: readonly string[]): readonly string[] {
    if (paths.length === 0) {
      return [];
    }
    const subject =
      paths.length === 1
        ? '1 file changed since stainlex wrote it'
        : `${String(paths.length)} files changed since stainlex wrote them`;
    return [`${subject}, by an edit, a formatter or an interrupted build: ${this.quote(paths)}`];
  }

  private describeForeign(paths: readonly string[]): readonly string[] {
    const subject = paths.length === 1 ? '1 file' : `${String(paths.length)} files`;
    return paths.length === 0 ? [] : [`${subject} stainlex did not write: ${this.quote(paths)}`];
  }

  private quote(paths: readonly string[]): string {
    return paths.map((path) => `'${path}'`).join(', ');
  }
}
