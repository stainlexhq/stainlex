import type { ISdkModel } from '@stainlex/sdk-model';
import { compareOrdinal } from '@stainlex/surface';
import { type IOutputFile, pinnedCheckoutActionReference } from '@stainlex/writer-kit';

import {
  buildReleaseDoctorScript,
  releaseDoctorScriptPath,
  releaseDoctorWorkflowPath,
} from '../constants/release-doctor.constant.js';
import { ReleaseDoctorEnvironmentConflictException } from '../exceptions/release-doctor-environment-conflict.exception.js';
import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IRegistryPublisher } from '../ports/registry-publisher.port.js';

/**
 * Writes the release doctor: `.github/workflows/release-doctor.yml` and
 * `bin/check-release-environment`, which fail a release early when a token the publish steps read is
 * unset (F39, M6 task 582).
 *
 * @remarks
 * Shaped from `is-py release-doctor.yml:2-6@12b6674` and `an-py release-doctor.yml@40155da` (release
 * workflow observed, §5.5): name `Release Doctor`, one `release_doctor` job on `ubuntu-latest` that
 * checks out and runs `bash ./bin/check-release-environment`, passing each secret it checks. It runs
 * on a pull request into `main` and by hand (the `is-py`, `is-ts` and `hy-ts` shape; the push shape
 * of `an-py` is the other, and which is current is UNCONFIRMED), only for a manual run or a head
 * branch starting `release-please`. The checks are the publishers' own (`listDoctorChecks`), so the
 * doctor checks exactly the variables the publish steps use (§5.5). Stainlex's own, UNCONFIRMED
 * choices:
 * - no repository-name condition and no `next` head branch: the first needs a repository name the
 *   model does not hold, the second is Stainless's hosted release branch;
 * - the job runs in the environment of the publish job that reads the secrets, the registry's own
 *   `release_environment` else `codeflow.release_environment`, written as a quoted YAML string like
 *   the publish workflows'. `an-py release-doctor.yml:12@40155da` runs its doctor in
 *   `production-release`, but no link from a key to that line is observed (§8), and a secret held
 *   only in a GitHub environment is invisible to a job outside it. An environment with required
 *   reviewers gates the doctor's pull-request runs on an approval. Token registries that name
 *   different environments are refused with `ReleaseDoctorEnvironmentConflictException`, not
 *   written as one doctor per environment;
 * - the doctor is written only where a publish workflow is, or a login to check (a Docker image), and a registry published under OIDC adds
 *   no check, leaving the script with an empty list as `hy-ts` has;
 * - `contents: read`, and the checked secret names without an organisation prefix.
 */
export class ReleaseDoctorService {
  /**
   * Lists the workflow and the script, when the target's publishers wrote publish files.
   *
   * @param model - the SDK model: what each publisher checks.
   * @param publishers - the registry publishers of the target being written.
   * @param publishFiles - the files those publishers wrote. None means nothing is published (a
   *   skipped target, `publish_packages: false`), so the target gets no doctor.
   * @returns the workflow, then the script; none when nothing is published.
   * @throws ReleaseDoctorEnvironmentConflictException when the token registries name different
   *   environments.
   */
  listFiles(
    model: ISdkModel,
    publishers: readonly IRegistryPublisher[],
    publishFiles: readonly IOutputFile[],
  ): IOutputFile[] {
    const checks = publishers.flatMap((publisher) => publisher.listDoctorChecks(model));
    if (publishFiles.length === 0 && checks.length === 0) {
      return [];
    }
    const variables = [
      ...new Map(checks.map((check) => [check.variableName, check])).values(),
    ].sort((left, right) => compareOrdinal(left.variableName, right.variableName));
    const environments = [...new Set(checks.map(({ releaseEnvironment }) => releaseEnvironment))];
    if (environments.length > 1) {
      throw new ReleaseDoctorEnvironmentConflictException(environments);
    }
    return [
      {
        path: releaseDoctorWorkflowPath,
        content: this.buildWorkflow(variables, environments[0] ?? null),
      },
      {
        path: releaseDoctorScriptPath,
        content: buildReleaseDoctorScript(
          variables,
          publishers.flatMap((publisher) => publisher.listRepositoryChecks?.(model) ?? []),
        ),
      },
    ];
  }

  /**
   * Writes the workflow.
   *
   * @param variables - the secrets and variables the script checks, passed to its step.
   * @param releaseEnvironment - the environment the job runs in, or `null` for none.
   */
  private buildWorkflow(
    variables: readonly IDoctorCheck[],
    releaseEnvironment: string | null,
  ): string {
    const jobEnvironment =
      releaseEnvironment === null
        ? ''
        : `    environment: ${JSON.stringify(releaseEnvironment)}
`;
    const lines = variables
      .map(({ isRepositoryVariable, variableName }) => {
        const context = isRepositoryVariable === true ? 'vars' : 'secrets';
        return `          ${variableName}: \${{ ${context}.${variableName} }}\n`;
      })
      .join('');
    const environment = lines === '' ? '' : `        env:\n${lines}`;
    return `# Checks the secrets the publish workflows read. Run it by hand before a release.
name: Release Doctor
on:
  pull_request:
    branches:
      - main
  workflow_dispatch:

jobs:
  release_doctor:
    name: release doctor
    runs-on: ubuntu-latest
${jobEnvironment}    if: github.event_name == 'workflow_dispatch' || startsWith(github.head_ref, 'release-please')
    permissions:
      contents: read

    steps:
      - uses: ${pinnedCheckoutActionReference}

      - name: Check release environment
        run: |
          bash ./${releaseDoctorScriptPath}
${environment}`;
  }
}
