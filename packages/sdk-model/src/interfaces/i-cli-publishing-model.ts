import type { ICliHomebrewModel } from './i-cli-homebrew-model.js';
import type { IRegistryPublishingModel } from './i-registry-publishing-model.js';

/**
 * How a CLI is published, from `targets.cli.publish` (F39, M10 task 820): its binaries on its own GitHub
 * release, and a Homebrew cask and Apple's notary only when their keys ask for them.
 */
export interface ICliPublishingModel extends IRegistryPublishingModel {
  /** The cask's texts, or `null` without `publish.homebrew`. Its tap is `ICliTargetModel.homebrewTapRepo`. */
  homebrew: ICliHomebrewModel | null;
  /** Whether the macOS binaries are signed and notarised: `publish.macos`. */
  isMacosNotarized: boolean;
  /** Whether the GitHub release is marked a pre-release: `publish.release.prerelease`. */
  isPrerelease: boolean;
  /** Who the Linux packages name as their maintainer: `organization.contact`, else its name. */
  maintainer: string;
}
