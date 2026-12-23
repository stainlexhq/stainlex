import { checkEnvironmentInstallFailedReason } from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import type { IUvPythonListEntry } from '../interfaces/i-uv-python-list-entry.js';

/**
 * Whether one parsed element is an interpreter as `uv python list --output-format json` prints it: a string
 * `implementation`, `version` and `variant`, and a string or `null` `path`.
 *
 * @param value - one element of the parsed array.
 * @returns whether it has the fields stainlex reads, typed.
 */
function isUvPythonListEntry(value: unknown): value is IUvPythonListEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return (
    hasStringField(value, 'implementation') &&
    hasStringField(value, 'version') &&
    hasStringField(value, 'variant') &&
    'path' in value &&
    (typeof value.path === 'string' || value.path === null)
  );
}

/**
 * Whether an object has a string field.
 *
 * @param value - the object.
 * @param name - the field's name.
 * @returns whether `value[name]` is a string.
 */
function hasStringField(value: object, name: string): boolean {
  return name in value && typeof Reflect.get(value, name) === 'string';
}

/**
 * Reads what `uv python list <request> --output-format json` printed (M18 task 1355, fix round 2).
 *
 * @param stdout - uv's standard output.
 * @returns the interpreters, in uv's order.
 * @throws CheckEnvironmentUnavailableException when it is not a JSON array of interpreters, as a uv whose
 *   output changed would print: the environment cannot be installed, never a raw parse error.
 */
export function parseUvPythonList(stdout: string): IUvPythonListEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    parsed = null;
  }
  if (!Array.isArray(parsed) || !parsed.every(isUvPythonListEntry)) {
    throw new CheckEnvironmentUnavailableException(
      `${checkEnvironmentInstallFailedReason}: uv python list printed no list of interpreters stainlex can read`,
      false,
    );
  }
  return parsed;
}
