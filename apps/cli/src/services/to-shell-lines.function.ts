import type { IShellLines } from '../interfaces/i-shell-lines.js';

/**
 * A word that Bash, Zsh and PowerShell all take as it is. A comma makes a list in PowerShell, an `@` begins one, an `=`
 * at the beginning names a program in Zsh, and an option with a dot in it falls in two in PowerShell.
 */
const plainPattern = /^(?:--|--?[a-z][a-z-]*|[\w/][\w./:=+-]*|\.{1,2}\/[\w./:=+-]*)$/i;

/** What PowerShell takes for a single quote: also the curly ones that a phone or a word processor writes. */
const powerShellQuotePattern = /['\u2018-\u201B]/g;

/**
 * Writes a command line for a person to paste into a shell, so that the program gets the very words.
 *
 * @param words - the program and its arguments.
 * @returns the line for a Unix shell and the one for PowerShell.
 * @remarks
 * PowerShell passes a `"` on as it is from version 7.3. Windows PowerShell 5.1 needs a backslash before it, which no line can
 * have for both.
 */
export function toShellLines(words: readonly string[]): IShellLines {
  const join = (quote: (word: string) => string): string =>
    words.map((word) => (plainPattern.test(word) ? word : `'${quote(word)}'`)).join(' ');
  return {
    unixShell: join((word) => word.replaceAll("'", String.raw`'\''`)),
    powerShell: join((word) => word.replace(powerShellQuotePattern, '$&$&')),
  };
}
