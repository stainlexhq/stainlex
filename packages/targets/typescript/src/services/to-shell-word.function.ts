import { quoteForShell } from '@stainlex/writer-kit';

/**
 * Quotes a word for a POSIX shell so that it reaches the program as written.
 *
 * @param word - any text.
 * @returns the word in single quotes, a quote inside it closed, escaped and reopened; a plain word is unchanged.
 */
export function toShellWord(word: string): string {
  return /^[\w@%+=:,./-]+$/u.test(word) ? word : quoteForShell(word);
}
