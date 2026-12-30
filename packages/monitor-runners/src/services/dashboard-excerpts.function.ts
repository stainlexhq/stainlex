import { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';

/**
 * Reads whether the dashboard a serverless run rewrites holds response excerpts (F50, task 1710):
 * `STAINLEX_MONITOR_NO_EXCERPTS`, as `--no-excerpts` is on the CLI. Shared by the Lambda and Workers entries, and free
 * of Node, so both read it the same way.
 *
 * @param variables - the runner's variables, from `IRunnerEnvironment`.
 * @returns `false` when the variable is `true`; `true` when it is unset, empty or `false`.
 * @throws Error naming the variable, never its value, when it is anything else: a value that is neither is a typo, and
 *   keeping the excerpts then would publish what the user meant to leave out.
 */
export function readIncludesDashboardExcerpts(
  variables: Readonly<Record<string, string>>,
): boolean {
  const { noExcerpts } = runnerEnvironmentVariables;
  const value = variables[noExcerpts] ?? '';
  if (value !== '' && value !== 'true' && value !== 'false') {
    throw new Error(`${noExcerpts} is not true or false`);
  }
  return value !== 'true';
}
