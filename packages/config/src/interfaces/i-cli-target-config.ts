import type { CliOutputFormatName } from '../constants/target-schema-fragments.constant.js';

import type { ICliGoSdkOptionsConfig } from './i-cli-go-sdk-options-config.js';
import type { ICliPublishConfig } from './i-cli-publish-config.js';
import type { ISkippableTargetConfig } from './i-skippable-target-config.js';

/**
 * The `targets.cli` section of `stainless.yml` (F30): the Go command-line tool built on the Go SDK.
 *
 * @remarks
 * The schema already validates every key (`targets-config.schema.ts`); this interface only types
 * them. Defaults and the derived repository and binary name are the SDK model's (task 707), cited
 * from `wiki/03-stainless-reference/targets/cli.md`.
 */
export interface ICliTargetConfig extends ISkippableTargetConfig {
  /** The CLI target edition, `cli.<YYYY-MM-DD>`. Absent means `cli.2025-10-08`, the only one. */
  readonly edition?: string;
  /** The name of the binary. Absent means the repository name (cli.md). */
  readonly binary_name?: string;
  /** The default output format. */
  readonly default_format?: CliOutputFormatName;
  /** The default format of GET endpoints returning JSON. */
  readonly default_json_get_format?: CliOutputFormatName;
  /** The default format of error output. */
  readonly default_error_format?: CliOutputFormatName;
  /** The Go SDK the CLI depends on. */
  readonly options?: ICliGoSdkOptionsConfig;
  /** Where the CLI is published: the shared keys plus Homebrew and macOS signing. */
  readonly publish?: ICliPublishConfig;
}
