import type { IJsonObject } from '@stainlex/config';

/**
 * An `output` block of `sdk-config.yml`, at the top level or in a target
 * (https://buildwithfern.com/learn/sdks/reference/sdk-config, retrieved 2026-12-24).
 */
export interface IFernSdkConfigOutput {
  /** `delivery`: `files`, `zip` or `github`. */
  delivery: string | null;
  /** `path`: the destination directory, for `files`. */
  path: string | null;
  /** `github.repository`, for `github` delivery. */
  githubRepository: string | null;
  /** `distribution`: the CLI's release channels, such as `homebrew`; empty when there are none. */
  distribution: IJsonObject;
}
