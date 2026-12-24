import { diff } from 'node:util';

/** The Node operation codes `util.diff` returns: a line only in the first list is `1`, only in the second `-1`. */
const removedLine = 1;
const addedLine = -1;

/**
 * Lists the lines that differ between two texts, as `stainlex init` prints them beside an existing
 * config.
 *
 * @remarks
 * Uses `node:util`'s `diff`, which Node marks experimental (stability 1); the CLI requires Node 24
 * or newer, and a test pins the sign of its operations.
 *
 * @param existingText - the text that is already there.
 * @param newText - the text that would replace it.
 * @returns each removed line as `- line` and each added line as `+ line`, in order.
 */
export const renderChangedLines = (existingText: string, newText: string): string[] => {
  const lines = (text: string): string[] => text.split(/\r?\n/);
  return diff(lines(existingText), lines(newText))
    .filter(([operation]) => operation === removedLine || operation === addedLine)
    .map(([operation, line]) => `${operation === removedLine ? '-' : '+'} ${line}`);
};
