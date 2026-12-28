/** A name the shell reads as one variable, which may sit in double quotes and expand (POSIX). */
export const shellVariablePattern = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/**
 * Quotes text for a POSIX shell in single quotes, each `'` in it closed, escaped and reopened, so
 * nothing in it expands, globs or splits: a config or spec string reaches a snippet as written.
 *
 * @param text - the text.
 * @returns the quoted text, such as `'it'\''s'`.
 */
export function quoteForShell(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}
