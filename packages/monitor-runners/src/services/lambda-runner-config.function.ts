import { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';
import { bundledReportsPrefix } from '../constants/bundled-runner.constant.js';
import { lambdaStateKey } from '../constants/lambda-runner.constant.js';
import type { ILambdaRunnerConfig } from '../interfaces/i-lambda-runner-config.js';
import { readDashboardPrefix } from './dashboard-prefix.function.js';
import { readIncludesDashboardExcerpts } from './dashboard-excerpts.function.js';
import { readEnvironmentName } from './environment-name.function.js';
import { isS3HistoryLocation } from './run-history-location.function.js';
import { parseS3Location } from './s3-location.function.js';

/**
 * Reads one variable that must be set.
 *
 * @param variables - the function's environment variables.
 * @param name - the variable's name.
 * @param purpose - what the variable is for, for the message.
 * @returns the variable's value.
 * @throws Error naming the variable and its purpose, never its value, when it is unset or empty.
 */
function requireVariable(
  variables: Readonly<Record<string, string>>,
  name: string,
  purpose: string,
): string {
  const value = variables[name] ?? '';
  if (value === '') {
    throw new Error(`${name} is not set: ${purpose}`);
  }
  return value;
}

/**
 * Reads where the run history is kept (M17 appendix §C.1): Lambda keeps it only in S3, as its disk does not outlive
 * the invocation.
 *
 * @param variables - the function's environment variables.
 * @returns the `s3://<bucket>/<prefix>` path; `null` when `STAINLEX_MONITOR_HISTORY` is unset or empty.
 * @throws Error naming the variable, never its value, when it is not an `s3://<bucket>/<prefix>` path.
 */
function readHistory(variables: Readonly<Record<string, string>>): string | null {
  const { history: historyVariable } = runnerEnvironmentVariables;
  const history = variables[historyVariable] ?? '';
  if (history === '') {
    return null;
  }
  if (!isS3HistoryLocation(history)) {
    throw new Error(`${historyVariable} is not an s3://<bucket>/<prefix> path`);
  }
  return history;
}

/**
 * Reads and checks the Lambda runner's configuration from its environment, once, at cold start (F48, M16 appendix §D.1).
 *
 * @param variables - the function's environment variables, from `IRunnerEnvironment`.
 * @param hasScripts - whether the bundle has scripts, which need Deno.
 * @returns the state path, the report directory, the named environment, the history, the dashboard prefix, whether it holds excerpts and the Deno binary.
 * @throws Error naming the variable, never its value, when `STAINLEX_MONITOR_BUCKET` is unset or empty or does not
 *   make an `s3://<bucket>/<key>` path, when `STAINLEX_MONITOR_HISTORY` is set and not an `s3://<bucket>/<prefix>`
 *   path, when `STAINLEX_MONITOR_NO_EXCERPTS` is not `true` or `false`, or when the bundle has scripts and
 *   `STAINLEX_TOOLCHAIN_DENO` is unset or empty.
 */
export function readLambdaRunnerConfig(
  variables: Readonly<Record<string, string>>,
  hasScripts: boolean,
): ILambdaRunnerConfig {
  const { bucket: bucketVariable, denoToolchain } = runnerEnvironmentVariables;
  const bucket = requireVariable(
    variables,
    bucketVariable,
    'it names the S3 bucket of the state and reports',
  );
  const denoPath = hasScripts
    ? requireVariable(
        variables,
        denoToolchain,
        'this bundle has scripts, which run on the Deno layer',
      )
    : null;
  const statePath = `s3://${bucket}/${lambdaStateKey}`;
  if (parseS3Location(statePath).bucket !== bucket) {
    throw new Error(`${bucketVariable} is not a bucket name: it must hold no "/"`);
  }
  return {
    statePath,
    reportDirectory: `s3://${bucket}/${bundledReportsPrefix}`,
    environmentName: readEnvironmentName(variables),
    history: readHistory(variables),
    dashboard: readDashboardPrefix(variables),
    includesDashboardExcerpts: readIncludesDashboardExcerpts(variables),
    denoPath,
  };
}
