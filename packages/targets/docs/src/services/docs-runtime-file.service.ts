import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IOutputFile } from '@stainlex/writer-kit';

import { docsOwnedPath } from '../constants/docs-target.constant.js';

/** `runtime/`, resolved the same way from `src/services/` and `dist/services/`. */
const defaultRuntimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));

/** The file that keeps an empty folder in Git, which no site needs. */
const placeholderFileName = '.gitkeep';

/**
 * Copies the docs runtime, the Astro integration with its routes and components, into the site (F45).
 *
 * @remarks
 * The whole folder is copied as it is, so adding a runtime file needs no change here.
 */
export class DocsRuntimeFileService {
  /**
   * @param runtimeDirectory - the runtime folder; this package's `runtime/` by default.
   */
  constructor(private readonly runtimeDirectory: string = defaultRuntimeDirectory) {}

  /**
   * Lists the runtime's files.
   *
   * @returns each file at its place under `src/stainlex/`, its text unchanged, in path order.
   */
  listFiles(): readonly IOutputFile[] {
    return (
      readdirSync(this.runtimeDirectory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== placeholderFileName)
        .map((entry) => join(entry.parentPath, entry.name))
        .map((sourcePath) => ({
          path: `${docsOwnedPath}${relative(this.runtimeDirectory, sourcePath).split(sep).join('/')}`,
          content: readFileSync(sourcePath, 'utf8'),
        }))
        // Code-unit order; paths are unique, so there is no tie.
        .sort((left, right) => (left.path < right.path ? -1 : 1))
    );
  }
}
