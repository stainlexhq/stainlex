/**
 * What SDKJSON says of one language's SDK package (`metadata[<language>]`, F45; appendix 2 §B).
 */
export interface ISdkJsonLanguageMetadata {
  /** The SDK's repository URL, or `null` when the config names none. */
  repo_url: string | null;
  /** A link to the SDK's code; `null`, as stainlex knows no more than the repository. */
  code_url: string | null;
  /** The package name, from `targets.<target>.package_name`. */
  package_title: string;
  /** The SDK's version. */
  version: string;
  /** The command that installs the package, as the target's README writes it; `''` when it has none. */
  install: string;
  /**
   * The class the SDK raises for an error response, by status (`ILanguageProfile.errorClassNames`); `{}` when the target
   * names none. Stainlex's own field.
   */
  errorClassNames: Readonly<Record<string, string>>;
}
