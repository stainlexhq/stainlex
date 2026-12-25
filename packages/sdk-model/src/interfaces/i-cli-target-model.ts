import type { CliOutputFormat } from '../enums/cli-output-format.enum.js';

import type { ICliGoSdkDependencyModel } from './i-cli-go-sdk-dependency-model.js';
import type { ICliPublishingModel } from './i-cli-publishing-model.js';
import type { IConfiguredTargetModel } from './i-configured-target-model.js';

/**
 * The CLI target, from `targets.cli` (F30, M8 task 707).
 *
 * @remarks
 * Built whenever `targets.cli` is present and not skipped. The repository and the binary name are
 * resolved here once, with M10 D209's derived defaults, so the CLI writer and the GoReleaser
 * publisher read the same values and never the config (R56); the `is…Derived` flags let M10 raise
 * its every-time Note. `target` is `cli`; the CLI has no `package_name`, so `packageName` is absent.
 */
export interface ICliTargetModel extends IConfiguredTargetModel, ICliGoSdkDependencyModel {
  /** `edition`, else `cli.2025-10-08`, the only CLI edition (cli.md). */
  edition: string;
  /**
   * `binary_name`, else the resolved repository's name (cli.md); with no repository, the Go package
   * name, else the organisation name, followed by `-cli`.
   */
  binaryName: string;
  /** Whether `binaryName` was derived rather than set. */
  isBinaryNameDerived: boolean;
  /**
   * The customer repo: `production_repo` as written (a bare `repo` filed under
   * `organization.github_org`); else the Go repo with a trailing `-go` swapped for `-cli`, or with
   * `-cli` appended (M10 D209); `null` when neither names one.
   */
  productionRepo: string | null;
  /** Whether `productionRepo` was derived from the Go repo rather than set. */
  isProductionRepoDerived: boolean;
  /** The repository `productionRepo` names, without its `#branch`, or `null` (R44, R56). */
  repositorySlug: string | null;
  /**
   * The version the CLI released last, from its own repository (M10 task 833); absent outside `build --integrate` and before
   * the first release. From major version 2 it is part of the CLI's module path (ruling R42).
   */
  releasedVersion?: string;
  /** How the CLI is published, or `null` under `codeflow.publish_packages: false` (M10 task 820). */
  publish: ICliPublishingModel | null;
  /** `publish.homebrew.tap_repo`, or `null` when the CLI is not published to Homebrew. */
  homebrewTapRepo: string | null;
  /** `default_format`, or absent. */
  defaultFormat?: CliOutputFormat;
  /** `default_json_get_format`, or absent. */
  defaultJsonGetFormat?: CliOutputFormat;
  /** `default_error_format`, or absent. */
  defaultErrorFormat?: CliOutputFormat;
}
