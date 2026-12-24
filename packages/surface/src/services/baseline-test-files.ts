import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { IBaselineTestFailure } from '../interfaces/i-baseline-test-failure.js';
import type { IBaselineTestLayout } from '../interfaces/i-baseline-test-layout.js';
import type { IScratchFile } from '../interfaces/i-scratch-file.js';
import { compareOrdinal } from './surface-type-text.js';

/**
 * Writes a path with forward slashes.
 *
 * @param path - a path from any platform.
 * @returns the same path with `/` separators.
 */
export function toForwardSlashes(path: string): string {
  return path.replaceAll('\\', '/');
}

/**
 * Tells whether a repository path lies under one of a layout's paths.
 *
 * @param path - a repository path with forward slashes.
 * @param layout - the layout.
 * @returns `true` when it is one of `directories` or below one.
 */
function isUnderLayout(path: string, layout: IBaselineTestLayout): boolean {
  return layout.directories.some(
    (directory) => directory === '.' || path === directory || path.startsWith(`${directory}/`),
  );
}

/**
 * Reads the test files of a layout from a directory holding a baseline's tree.
 *
 * @param baselineDirectory - the directory the baseline revision was written to.
 * @param layout - where the tests are and which files are tests.
 * @returns the files, sorted by path, with their bytes.
 */
export async function readBaselineTestFiles(
  baselineDirectory: string,
  layout: IBaselineTestLayout,
): Promise<IScratchFile[]> {
  const entries = await readdir(baselineDirectory, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      toForwardSlashes(relative(baselineDirectory, join(entry.parentPath, entry.name))),
    )
    .filter((path) => isUnderLayout(path, layout) && layout.filePattern.test(path))
    .sort(compareOrdinal);
  return Promise.all(
    paths.map(async (path) => ({ path, bytes: await readFile(join(baselineDirectory, path)) })),
  );
}

/**
 * Makes a path a check tool printed relative to the directory the tool ran in.
 *
 * @param printedPath - a path as the tool printed it, relative or absolute.
 * @param scratchDirectory - the directory the tool ran in.
 * @returns the path relative to it, with forward slashes; a path outside it is returned as printed.
 */
export function toScratchRelativePath(printedPath: string, scratchDirectory: string): string {
  // A Windows drive letter is read in upper case: pyright prints `c:\…` for `C:\…` (M7 parity round 1).
  const toComparable = (path: string): string =>
    toForwardSlashes(path).replace(/^[a-z]:/, (drive) => drive.toUpperCase());
  const prefix = `${toComparable(scratchDirectory).replace(/\/$/, '')}/`;
  const path = toComparable(printedPath);
  return path.startsWith(prefix) ? path.slice(prefix.length) : toForwardSlashes(printedPath);
}

/**
 * Writes a tool's output without the scratch directories it ran in, so a message never names a
 * directory that is gone and the same failure reads alike on every machine.
 *
 * @param output - what a command printed.
 * @param directories - the directories the command ran in or read from.
 * @returns the output with each directory, in either separator and in any letter case (pyright
 *   prints `c:\…` for `C:\…`), written as `.`.
 */
export function hideScratchDirectories(output: string, directories: readonly string[]): string {
  const toPattern = (path: string): RegExp =>
    new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return directories.reduce(
    (text, directory) =>
      text.replace(toPattern(directory), '.').replace(toPattern(toForwardSlashes(directory)), '.'),
    output,
  );
}

/**
 * Orders two failures by file, then symbol (none first), then message.
 *
 * @param left - one failure.
 * @param right - the other.
 * @returns a negative number when `left` ranks first, a positive one when `right` does.
 */
export function compareFailures(left: IBaselineTestFailure, right: IBaselineTestFailure): number {
  const keys: ReadonlyArray<readonly [string, string]> = [
    [left.testFile ?? '', right.testFile ?? ''],
    [left.symbol ?? '', right.symbol ?? ''],
    [left.message, right.message],
  ];
  const decided = keys.map(([a, b]) => compareOrdinal(a, b)).find((order) => order !== 0);
  return decided ?? 0;
}

/**
 * Keys a failure by its file, symbol and message, the identity under which a failure is kept once
 * and under which a head failure matches a base one. The symbol stands in for the rule: each reader
 * derives it from the rule and the message.
 *
 * @param failure - the failure.
 * @returns the key.
 */
export function toFailureKey({ testFile, symbol, message }: IBaselineTestFailure): string {
  return JSON.stringify([testFile, symbol, message]);
}
