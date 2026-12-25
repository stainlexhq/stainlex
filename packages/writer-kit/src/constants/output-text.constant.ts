import type { IOutputFile } from '../interfaces/i-output-file.js';

/**
 * Gives a text LF line endings.
 *
 * @param text - the text.
 * @returns the text with every `\r\n` and lone `\r` as `\n`.
 */
export const toLfText = (text: string): string => text.replace(/\r\n?/g, '\n');

/**
 * Orders two output files by path, in code-unit order rather than `localeCompare`, because the order
 * must not depend on the machine's locale (P3).
 *
 * @param left - a file or entry.
 * @param right - another.
 * @returns a negative, zero or positive number, as `Array.prototype.sort` takes.
 */
export const compareByPath = (
  left: Pick<IOutputFile, 'path'>,
  right: Pick<IOutputFile, 'path'>,
): number => {
  if (left.path === right.path) {
    return 0;
  }
  return left.path < right.path ? -1 : 1;
};
