/** A version of stainlex, and nothing that a shell would take for more. */
const versionPattern = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?$/i;

/** An argument every shell takes as it is. */
const plainPattern = /^[\w./:=@+,-]+$/;

/** An argument that is safe between double quotes, in `cmd` and PowerShell too. */
const quotablePattern = /^[^"$`\\!%]*$/;

/**
 * Writes the line that runs the same command with another version of stainlex (F50, design part 1 §5.4).
 *
 * @param version - the version, as a file in the public store names it. A person will paste the line into a shell, so anything
 *   but a version gives no line.
 * @param commandArguments - what the person typed after `stainlex`.
 * @returns the line, such as `npx @stainlex/cli@1.2.3 status incident resolve abc123def456`; `null` without a version.
 */
export function toNpxLine(
  version: string | null,
  commandArguments: readonly string[],
): string | null {
  if (version === null || !versionPattern.test(version)) return null;
  return toShellLine('npx', `@stainlex/cli@${version}`, ...commandArguments);
}

/**
 * Writes a line for a person to paste into a shell.
 *
 * @param words - the program and its arguments.
 * @returns the line, with quotes where a shell needs them.
 */
export function toShellLine(...words: readonly string[]): string {
  return words.map(quoteArgument).join(' ');
}

/** @returns an argument as a shell takes it back. */
function quoteArgument(argument: string): string {
  if (plainPattern.test(argument)) return argument;
  return quotablePattern.test(argument)
    ? `"${argument}"`
    : `'${argument.replaceAll("'", String.raw`'\''`)}'`;
}
