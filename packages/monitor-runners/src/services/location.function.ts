import { defaultMonitorLocation } from '@stainlex/monitor';

import { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';

/**
 * Reads the location every run of a serverless deploy reports (F48 M17, design 2 §7.3): `STAINLEX_MONITOR_LOCATION`, as
 * `--location` is on the CLI. Shared by the Lambda and Workers entries, and free of Node.
 *
 * @remarks
 * The value is checked by `runMonitorOnce`, which refuses one outside the location pattern.
 *
 * @param variables - the runner's variables, from `IRunnerEnvironment`.
 * @returns the location; `default` when the variable is unset or empty.
 */
export function readMonitorLocation(variables: Readonly<Record<string, string>>): string {
  const location = variables[runnerEnvironmentVariables.location] ?? '';
  return location === '' ? defaultMonitorLocation : location;
}
