import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IRepositoryCheck } from '../interfaces/i-repository-check.js';

/** Where the release doctor workflow is written (release workflow observed, §5.5). */
export const releaseDoctorWorkflowPath = '.github/workflows/release-doctor.yml';

/** Where the release doctor script is written (release workflow observed, §5.5). */
export const releaseDoctorScriptPath = 'bin/check-release-environment';

/**
 * Builds the text of `bin/check-release-environment`: one error per unset variable, a heading and the
 * list, exit 1; with none, a ready message.
 *
 * @remarks
 * Shaped from `an-py bin/check-release-environment:3-25@40155da` and `is-py ...:5-7@12b6674` (release
 * workflow observed, §5.5; bot-only): it collects an error string per unset variable, prints a heading
 * and the list, and exits 1, or prints a ready message. Under OIDC the list stays empty and the script
 * still exists (`hy-ts :3-5@22f83f9`). The message wording is stainlex's own, UNCONFIRMED: §5.5 records
 * only that the name in it follows the variable. The script tests whether each variable is set and
 * prints the variable's name, never its value: it has no tracing, no `echo` of a value and writes no
 * file, so a token never reaches the log.
 *
 * @param variables - the secrets and the repository variables to check, in the order they are checked.
 * @param repositoryChecks - what the repository itself must have, checked after the secrets; only a CLI has any.
 * @returns the script.
 */
export function buildReleaseDoctorScript(
  variables: readonly IDoctorCheck[],
  repositoryChecks: readonly IRepositoryCheck[] = [],
): string {
  const variableChecks = variables.map(({ isRepositoryVariable, variableName }) => {
    const kind = isRepositoryVariable === true ? 'variable' : 'secret';
    return `if [[ -z "\${${variableName}:-}" ]]; then
  errors+=("The ${variableName} ${kind} has not been set. Set it in this repository's ${kind}s or your organization's ${kind}s.")
fi
`;
  });
  const otherChecks = repositoryChecks.map(
    ({ problem, test }) => `if ! ${test}; then
  errors+=("${problem}")
fi
`,
  );
  const checks = [...variableChecks, ...otherChecks].join('\n');
  return `#!/usr/bin/env bash

set -euo pipefail

errors=()

${checks}${checks === '' ? '' : '\n'}if [[ \${#errors[@]} -gt 0 ]]; then
  echo "Found the following errors in the release environment:"
  echo
  for error in "\${errors[@]}"; do
    echo "- $error"
  done
  exit 1
fi

echo "The environment is ready to publish releases."
`;
}
