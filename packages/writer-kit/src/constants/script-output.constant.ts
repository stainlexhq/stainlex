import { posix } from 'node:path';

import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';

/**
 * What the generated `scripts/mock` leaves in the SDK's folder: Steady's log, beside the script's
 * own output (`renderMockScriptLines`).
 */
export const mockLogFileName = '.stdy.log';

/** The characters of a regular expression that a pattern means literally. */
const regExpSpecialCharacters = /[.+?^${}()|[\]\\]/g;

/** The lock files the package managers of the generated scripts write. A build carries them over (R90). */
const lockFileNames: ReadonlySet<string> = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'requirements-dev.lock',
  'requirements.lock',
  'uv.lock',
  'yarn.lock',
]);

/**
 * Turns the names of a pattern into a regular expression's source, a star being any text within one name.
 *
 * @param names - the pattern's names, joined by slashes, without the slash at either end.
 * @param isAtRoot - whether the first name lies in the output path itself, not in any folder.
 */
const toPathSource = (names: string, isAtRoot: boolean): string =>
  (isAtRoot ? '^' : '(?:^|/)') +
  names.replace(regExpSpecialCharacters, String.raw`\$&`).replaceAll('*', '[^/]*');

/** Whether an entry is the folder a pattern names, a link in its place included, or lies inside it. */
const isInFolder = ({ path, isDirectory, isLink }: IFileSystemEntry, source: string): boolean =>
  new RegExp(`${source}/`).test(path) ||
  ((isDirectory || isLink) && new RegExp(`${source}$`).test(path));

/** Whether an entry is the file a pattern names, or one of the folders the pattern puts it in. */
const isFileOrItsFolder = (
  { path, isDirectory }: IFileSystemEntry,
  names: string,
  isAtRoot: boolean,
): boolean => {
  if (!isDirectory) {
    return new RegExp(`${toPathSource(names, isAtRoot)}$`).test(path);
  }
  const segments = names.split('/');
  return segments
    .slice(1)
    .some((_, index) =>
      new RegExp(`${toPathSource(segments.slice(0, index + 1).join('/'), isAtRoot)}$`).test(path),
    );
};

/**
 * Reads whether an entry of the output path is something a generated script produced.
 *
 * @param entry - the file or folder, with a POSIX path relative to the output path.
 * @param patterns - the target's patterns (`ITargetWriter.listScriptOutputs`), close to `.gitignore`'s form.
 *   A leading slash fixes the pattern to the root; without one it matches in any folder. A star is any text
 *   within one name. A trailing slash names a folder with everything in it; without one the pattern names a file.
 * @returns `true` when a pattern names the entry, or a folder above it as a whole. A folder that a file
 *   pattern leads through matches too, but nothing else inside it does, so a user's file there is refused (R90).
 */
export const isScriptOutput = (entry: IFileSystemEntry, patterns: readonly string[]): boolean =>
  patterns.some((pattern) => {
    const isAtRoot = pattern.startsWith('/');
    const names = pattern.replace(/^\/|\/$/g, '');
    return pattern.endsWith('/')
      ? isInFolder(entry, toPathSource(names, isAtRoot))
      : isFileOrItsFolder(entry, names, isAtRoot);
  });

/**
 * Reads whether an entry is a lock file that a generated script wrote, which a build carries over into the new
 * output, because it holds the versions the user has settled on (R90).
 *
 * @param entry - the file or folder, with a POSIX path relative to the output path.
 * @param patterns - the target's patterns, as for `isScriptOutput`.
 * @returns `true` for a lock file that a file pattern names; `false` for one inside a folder a script fills,
 *   such as `node_modules`.
 */
export const isScriptLockFile = (entry: IFileSystemEntry, patterns: readonly string[]): boolean =>
  !entry.isDirectory &&
  lockFileNames.has(posix.basename(entry.path)) &&
  isScriptOutput(
    entry,
    patterns.filter((pattern) => !pattern.endsWith('/')),
  );
