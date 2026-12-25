import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { stainlessFileCatalogue } from '../constants/stainless-file-catalogue.constant.js';
import { toPosixPath } from '../constants/posix-path.constant.js';
import { StainlessSearchScope } from '../enums/stainless-search-scope.enum.js';
import type { IFoundStainlessFile } from '../interfaces/i-found-stainless-file.js';
import type { IStainlessFileCatalogueEntry } from '../interfaces/i-stainless-file-catalogue-entry.js';

/** A directory holding this marks a repository root, which the upward search never leaves. */
const repositoryMarker = '.git';

/** The leading character that makes a catalogue name a suffix pattern. */
const patternMarker = '*';

/**
 * Finds the Stainless config-repo files in a project, by the one `stainlessFileCatalogue`.
 *
 * @remarks
 * Configs are looked for in the start directory only; workspace files also in each parent up to
 * the first directory holding `.git`, as the workspace-file reader searches. Output is sorted by
 * path so it never depends on directory order (P3). Reads the file system, never writes.
 */
export class StainlessFileScanService {
  /**
   * Lists every catalogued Stainless file visible from a directory.
   *
   * @param startDirectory - an absolute directory; a missing one has no files, and finds none.
   * @returns the files found, sorted by path; one entry per file and matching catalogue entry.
   */
  findStainlessFiles(startDirectory: string): IFoundStainlessFile[] {
    const upwardDirectories = this.listUpwardDirectories(startDirectory);
    const found = stainlessFileCatalogue.flatMap((entry) =>
      (entry.searchScope === StainlessSearchScope.walkingUp
        ? upwardDirectories
        : [startDirectory]
      ).flatMap((directory) => this.matchEntry(directory, entry)),
    );
    return found.sort((left, right) => compareText(left.path, right.path));
  }

  /**
   * Says whether a file's name is one the catalogue lists, wherever the file sits.
   *
   * @param path - a file path, in either separator.
   * @returns whether discovery treats the file as a Stainless config or workspace file.
   */
  isStainlessFileName(path: string): boolean {
    const posixPath = toPosixPath(path);
    return stainlessFileCatalogue.some((entry) =>
      entry.name.startsWith(patternMarker)
        ? posixPath.endsWith(entry.name.slice(patternMarker.length))
        : posixPath === entry.name || posixPath.endsWith(`/${entry.name}`),
    );
  }

  /** The start directory and each parent, up to and including the first holding `.git`. */
  private listUpwardDirectories(startDirectory: string): string[] {
    const directories = [startDirectory];
    let directory = startDirectory;
    let parent = dirname(directory);
    while (!existsSync(join(directory, repositoryMarker)) && parent !== directory) {
      directories.push(parent);
      directory = parent;
      parent = dirname(directory);
    }
    return directories;
  }

  /** The names in a directory, or none when it is missing or unreadable. */
  private listDirectoryNames(directory: string): string[] {
    try {
      return readdirSync(directory);
    } catch {
      return [];
    }
  }

  /** The files in one directory that one catalogue entry names. */
  private matchEntry(
    directory: string,
    entry: IStainlessFileCatalogueEntry,
  ): IFoundStainlessFile[] {
    const names = entry.name.startsWith(patternMarker)
      ? this.listDirectoryNames(directory).filter((name) =>
          name.endsWith(entry.name.slice(patternMarker.length)),
        )
      : [entry.name];
    return names
      .map((name) => join(directory, ...name.split('/')))
      .filter((path) => statSync(path, { throwIfNoEntry: false })?.isFile() === true)
      .map((path) => ({ path: toPosixPath(path), entry }));
  }
}

/** Code-unit order: locale-independent, so output is the same on every machine (P3). */
function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}
