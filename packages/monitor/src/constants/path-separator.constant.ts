/** The forward slash, a path separator on every platform. */
const forwardSlash = '/';

/** The backslash, a path separator on Windows. */
const backslash = '\\';

/**
 * Drops every trailing `/` or `\` from a directory or output prefix before a path is joined to it.
 *
 * @remarks
 * One backwards pass, so the time is linear in the input. A regular expression such as `/[/\\]+$/` backtracks
 * quadratically on a long run of separators followed by another character (CodeQL `js/polynomial-redos`), and these
 * values come from the caller: a CLI flag, an environment variable or the library API.
 *
 * @param value - the directory or prefix as given.
 * @returns the value without trailing separators; `''` when it is only separators.
 */
export function trimTrailingSeparators(value: string): string {
  let end = value.length;
  while (end > 0 && (value[end - 1] === forwardSlash || value[end - 1] === backslash)) {
    end -= 1;
  }
  return value.slice(0, end);
}
