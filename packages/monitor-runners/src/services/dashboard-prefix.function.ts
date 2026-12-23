import { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';

/**
 * Reads where a serverless run rewrites the dashboard site after each run (F48 M17, design §4.7):
 * `STAINLEX_MONITOR_DASHBOARD`, as `--dashboard` is on the CLI. Shared by the Lambda and Workers entries, and free of
 * Node, so every runner reads it the same way.
 *
 * @param variables - the runner's variables, from `IRunnerEnvironment`.
 * @returns the prefix, in the report store's form of a path; `null`, for no dashboard, when the variable is unset or
 *   empty.
 */
export function readDashboardPrefix(variables: Readonly<Record<string, string>>): string | null {
  const prefix = variables[runnerEnvironmentVariables.dashboard] ?? '';
  return prefix === '' ? null : prefix;
}
