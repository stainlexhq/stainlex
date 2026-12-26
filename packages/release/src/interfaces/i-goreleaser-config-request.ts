import type { ICliPublishingModel } from '@stainlex/sdk-model';

/** What `.goreleaser.yml` is written from (F39, M10 task 820). */
export interface IGoreleaserConfigRequest extends Pick<
  ICliPublishingModel,
  'homebrew' | 'isMacosNotarized' | 'isPrerelease' | 'maintainer'
> {
  /** The binary's name, which is also the project's, the cask's and its folder's in `cmd/`. */
  readonly binaryName: string;
  /** `owner/repository` of the Homebrew tap, or `null` without `publish.homebrew`. */
  readonly homebrewTapRepo: string | null;
  /** What the CLI is, in one sentence. */
  readonly description: string;
  /** The API's documentation, or `null`. */
  readonly homepage: string | null;
  /** The licence's name, as `settings.license` gives it. */
  readonly licenseName: string;
}
