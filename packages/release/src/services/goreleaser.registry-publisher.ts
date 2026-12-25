import { goreleaserRegistry, type ICliPublishingModel, type ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import {
  goreleaserConfigPath,
  homebrewTapTokenVariable,
  macosSecretVariables,
  renderGoreleaserConfig,
} from '../constants/goreleaser-config.constant.js';
import {
  goreleaserPublishWorkflowPath,
  renderPublishReleaseWorkflow,
} from '../constants/goreleaser-workflows.constant.js';
import {
  releaseCliGuideUrl,
  releaseTokenVariable,
} from '../constants/release-cli-guide.constant.js';
import { releaseConfigFileName } from '../constants/release-files.constant.js';
import { releaseSourceBranch } from '../constants/release-pull-request.constant.js';
import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IRepositoryCheck } from '../interfaces/i-repository-check.js';
import type { IRegistryPublisher } from '../ports/registry-publisher.port.js';

/**
 * Publishes a generated CLI with GoReleaser: its programs, archives and Linux packages on the CLI's own GitHub
 * release, and a Homebrew cask when `targets.cli.publish.homebrew` asks for one (F39, D207, M10 task 820).
 *
 * @remarks
 * Written for every CLI unless `codeflow.publish_packages: false` (ruling R62). `go install` needs none of it: the
 * tag alone publishes the module, as for the Go SDK.
 */
export class GoreleaserRegistryPublisher implements IRegistryPublisher {
  /** GoReleaser. */
  readonly registry: string = goreleaserRegistry;

  /**
   * Lists the release workflow and the GoReleaser config.
   *
   * @param model - the SDK model: its CLI target and how it is published.
   * @returns the files, in path order; none without a CLI or when packages are not published.
   */
  listFiles(model: ISdkModel): IOutputFile[] {
    const { cliTarget, client, docsUrl } = model;
    const publish = cliTarget?.publish ?? null;
    if (cliTarget === null || publish === null) {
      return [];
    }
    const { binaryName, homebrewTapRepo } = cliTarget;
    return [
      {
        path: goreleaserPublishWorkflowPath,
        content: renderPublishReleaseWorkflow(
          publish.releaseEnvironment,
          this.listSecretVariables(publish),
        ),
      },
      {
        path: goreleaserConfigPath,
        content: renderGoreleaserConfig({
          ...publish,
          binaryName,
          homebrewTapRepo,
          description: `The command-line tool for the ${client.className} REST API`,
          homepage: docsUrl,
          licenseName: client.license.name,
        }),
      },
    ];
  }

  /**
   * Lists the secrets a release needs, which the release doctor checks (M10 task 821).
   *
   * @param model - the SDK model.
   * @returns the token of the workflow that opens the release pull request and pushes the tag, then the Homebrew tap's
   *   token and the macOS secrets, each only when its key asks for it.
   */
  listDoctorChecks({ cliTarget }: ISdkModel): IDoctorCheck[] {
    const publish = cliTarget?.publish ?? null;
    return publish === null
      ? []
      : [releaseTokenVariable, ...this.listSecretVariables(publish)].map((variableName) => ({
          registry: this.registry,
          variableName,
          releaseEnvironment: publish.releaseEnvironment,
        }));
  }

  /**
   * Lists what a first release needs in the repository, and no file of the build gives (M10 release review I5).
   *
   * @param model - the SDK model.
   * @returns the release-please config, the `next` branch, and `production_repo` when the config does not set it.
   */
  listRepositoryChecks({ cliTarget }: ISdkModel): IRepositoryCheck[] {
    const isRepositoryNamed =
      cliTarget?.isProductionRepoDerived === false && cliTarget.productionRepo !== null;
    return [
      {
        test: `[[ -f ${releaseConfigFileName} ]]`,
        problem: `There is no ${releaseConfigFileName}. See ${releaseCliGuideUrl} for one to start from.`,
      },
      {
        test: `git ls-remote --exit-code origin refs/heads/${releaseSourceBranch} >/dev/null 2>&1`,
        problem: `The repository has no '${releaseSourceBranch}' branch, which the release pull request comes from. See ${releaseCliGuideUrl}.`,
      },
      ...(isRepositoryNamed
        ? []
        : [
            {
              test: 'false',
              problem: `targets.cli.production_repo is not set in your config, so a release does not find this repository. Set it and build the CLI again. See ${releaseCliGuideUrl}.`,
            },
          ]),
    ];
  }

  /** The repository's secrets a release reads: none without a key that sends something to a third party. */
  private listSecretVariables({ homebrew, isMacosNotarized }: ICliPublishingModel): string[] {
    return [
      ...(homebrew === null ? [] : [homebrewTapTokenVariable]),
      ...(isMacosNotarized ? macosSecretVariables : []),
    ];
  }
}
