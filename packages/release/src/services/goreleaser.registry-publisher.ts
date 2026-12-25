import { goreleaserRegistry, type ICliPublishingModel, type ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import {
  goreleaserConfigPath,
  homebrewTapTokenVariable,
  macosSecretVariables,
  renderGoreleaserConfig,
} from '../constants/goreleaser-config.constant.js';
import {
  cliCiWorkflowPath,
  goreleaserPublishWorkflowPath,
  renderCliCiWorkflow,
  renderPublishReleaseWorkflow,
} from '../constants/goreleaser-workflows.constant.js';
import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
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
   * Lists the CLI's own checks, the release workflow and the GoReleaser config.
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
      { path: cliCiWorkflowPath, content: renderCliCiWorkflow() },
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
   * Lists the secrets the release workflow passes, which the release doctor checks (M10 task 821).
   *
   * @param model - the SDK model.
   * @returns the Homebrew tap's token and the macOS secrets, each only when its key asks for it.
   */
  listDoctorChecks({ cliTarget }: ISdkModel): IDoctorCheck[] {
    const publish = cliTarget?.publish ?? null;
    return publish === null
      ? []
      : this.listSecretVariables(publish).map((variableName) => ({
          registry: this.registry,
          variableName,
          releaseEnvironment: publish.releaseEnvironment,
        }));
  }

  /** The repository's secrets a release reads: none without a key that sends something to a third party. */
  private listSecretVariables({ homebrew, isMacosNotarized }: ICliPublishingModel): string[] {
    return [
      ...(homebrew === null ? [] : [homebrewTapTokenVariable]),
      ...(isMacosNotarized ? macosSecretVariables : []),
    ];
  }
}
