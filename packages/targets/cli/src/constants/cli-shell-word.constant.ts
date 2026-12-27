/** A shell word that needs no quoting: letters, digits and the punctuation a shell leaves alone. */
const bareShellWordPattern = /^[\w./:@%+=,-]+$/u;

/**
 * Writes a text as one word of a POSIX shell.
 *
 * @param text - the text.
 * @returns the text, in single quotes when a shell would split or expand it.
 */
export const toShellWord = (text: string): string =>
  bareShellWordPattern.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
