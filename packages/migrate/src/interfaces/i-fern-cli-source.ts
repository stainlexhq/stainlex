import type { IJsonObject } from '@stainlex/config';

/** One Fern CLI's settings, read the same way from `generators.yml` and from `sdk-config.yml`. */
export interface IFernCliSource {
  /** What a finding calls the CLI's entry, such as "The cli target". */
  description: string;
  /** The generator's own options: `config` in `generators.yml`, `generation` in `sdk-config.yml`. */
  options: IJsonObject;
  /** The key of `options`, for a finding. */
  optionsKey: string;
  /** The release channels, such as `homebrew` and `scoop`. */
  distribution: IJsonObject;
  /** The key path of `distribution`, for a finding. */
  distributionKey: string;
  /** Further settings with no stainlex key, by key path, such as `package.license`. */
  otherKeys: readonly string[];
}
