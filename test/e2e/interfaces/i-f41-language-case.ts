/** One language whose SDK the F41 acceptance suite of Python and Go builds and checks. */
export interface IF41LanguageCase {
  /** The target's name. */
  readonly target: string;
  /** The target's line in the config. */
  readonly configLine: string;
  /** Where the baseline test that names the model's type is written, in the SDK. */
  readonly testPath: string;
  /** That test's text. */
  readonly testText: string;
  /** The type the model `account` gives, as the surface names it. */
  readonly oldType: string;
  /** The type the model `customer` gives. */
  readonly newType: string;
  /** The commands the SDK's `scripts/detect-breaking-changes` runs, which its tools must take. */
  readonly checkCommand: string;
}
