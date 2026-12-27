import type { ICliHomebrewPublishConfig } from './i-cli-homebrew-publish-config.js';
import type { IJsonObject } from './i-json-value.js';
import type { ISharedPublishConfig } from './i-shared-publish-config.js';

/**
 * `targets.cli.publish` (F30, F39): the keys every target's `publish` accepts, plus the CLI's release
 * environment, macOS signing and Homebrew.
 */
export interface ICliPublishConfig extends ISharedPublishConfig {
  /** The GitHub environment the CLI's publish workflow runs in. */
  readonly release_environment?: string;
  /**
   * macOS signing and notarisation: a flag, or an object the schema leaves open because its keys are
   * UNCONFIRMED (`targets-config.schema.ts`).
   */
  readonly macos?: boolean | IJsonObject;
  /** The Homebrew formula published for the CLI. */
  readonly homebrew?: ICliHomebrewPublishConfig;
}
