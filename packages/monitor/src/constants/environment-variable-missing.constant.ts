/** The diagnostic code raised for a check that uses an `{{env.NAME}}` that is not set, or is set to an empty text. */
export const environmentVariableMissingCode = 'Monitor/EnvironmentVariableMissing';

/**
 * Matches the message {@link buildEnvironmentVariableMissingMessage} writes, and the one in a report saved before it said
 * "or empty"; its one group is the variable name.
 */
const environmentVariableMissingPattern =
  /^Check "(?:.*)" uses \{\{env\.([^}]+)\}\}(?: in .+)?, which is not set(?: or empty)?; the check is skipped\.$/u;

/**
 * Writes the message of `Monitor/EnvironmentVariableMissing`: the one format pre-flight raises and
 * {@link parseEnvironmentVariableMissingName} reads back.
 *
 * @param checkName - the check's name.
 * @param variableName - the unset variable's name, without `{{env.` and `}}`.
 * @param field - the field that reads it, when it is not in the check itself, such as `environments.local.baseUrl`.
 * @returns the diagnostic message.
 */
export function buildEnvironmentVariableMissingMessage(
  checkName: string,
  variableName: string,
  field: string | null = null,
): string {
  const place = field === null ? '' : ` in ${field}`;
  return `Check "${checkName}" uses {{env.${variableName}}}${place}, which is not set or empty; the check is skipped.`;
}

/**
 * Reads the variable name back from a message {@link buildEnvironmentVariableMissingMessage} wrote.
 *
 * @param message - a `Monitor/EnvironmentVariableMissing` message.
 * @returns the variable's name, or `undefined` when the message is not in that format.
 */
export function parseEnvironmentVariableMissingName(message: string): string | undefined {
  return environmentVariableMissingPattern.exec(message)?.[1];
}
