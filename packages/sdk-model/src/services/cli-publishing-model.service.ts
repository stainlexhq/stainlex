import type { ICliPublishConfig, ICliTargetConfig, IStainlessConfig } from '@stainlex/config';

import { goreleaserRegistry } from '../constants/package-registries.constant.js';
import { RegistryAuthMethod } from '../enums/registry-auth-method.enum.js';
import type { ICliHomebrewModel } from '../interfaces/i-cli-homebrew-model.js';
import type { ICliPublishingModel } from '../interfaces/i-cli-publishing-model.js';

/**
 * Builds how a CLI is published, from `targets.cli.publish` (F39, M10 task 820): always on its own GitHub
 * release (ruling R62), unless `codeflow.publish_packages: false` turns publishing off as for every target
 * (F39, task 582).
 *
 * @remarks
 * The release uploads with the workflow's own token, so there is no trusted publishing to choose. The object
 * form of `publish.macos` notarises as `true` does: its keys are UNCONFIRMED.
 */
export class CliPublishingModelService {
  /**
   * Builds the model.
   *
   * @param cli - `targets.cli`.
   * @param config - the validated config, for the organisation and `codeflow`.
   * @param repositorySlug - the CLI's repository, or `null`.
   * @returns the model, or `null` when packages are not published.
   */
  buildPublishing(
    { publish = {} }: ICliTargetConfig,
    config: IStainlessConfig,
    repositorySlug: string | null,
  ): ICliPublishingModel | null {
    const { codeflow, organization } = config;
    if (codeflow?.publish_packages === false) {
      return null;
    }
    return {
      registry: goreleaserRegistry,
      authMethod: RegistryAuthMethod.token,
      releaseEnvironment: publish.release_environment ?? codeflow?.release_environment ?? null,
      homebrew: this.buildHomebrew(publish, config, repositorySlug),
      ...this.readFlags(publish),
      maintainer: organization.contact ?? organization.name,
    };
  }

  /** The two settings that are off when their key is absent. */
  private readFlags({
    macos = false,
    release,
  }: ICliPublishConfig): Pick<ICliPublishingModel, 'isMacosNotarized' | 'isPrerelease'> {
    return { isMacosNotarized: macos !== false, isPrerelease: release?.prerelease ?? false };
  }

  /** What the cask says, or `null` without `publish.homebrew`. */
  private buildHomebrew(
    { homebrew }: ICliPublishConfig,
    { organization }: IStainlessConfig,
    repositorySlug: string | null,
  ): ICliHomebrewModel | null {
    if (homebrew === undefined) {
      return null;
    }
    const repositoryUrl = repositorySlug === null ? null : `https://github.com/${repositorySlug}`;
    return {
      homepage: homebrew.homepage ?? organization.docs ?? repositoryUrl,
      description: homebrew.description ?? null,
    };
  }
}
