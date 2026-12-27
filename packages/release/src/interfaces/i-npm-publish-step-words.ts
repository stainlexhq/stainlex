/** The shell words in which the steps that publish one npm package differ (`buildNpmPublishScript`, F39). */
export interface INpmPublishStepWords {
  /** The path of the package's `package.json`. */
  readonly manifest: string;
  /** What `npm view` is given besides the name, with the space before it; empty for nothing. */
  readonly viewOptions: string;
  /** The steps that set `LAST_VERSION`, empty for a package that is new, and `IS_NEW`. */
  readonly lastVersionSteps: string;
  /** The steps that set `ACCESS`, the level that is named; empty for none. */
  readonly accessSteps: string;
  /** The steps that publish. */
  readonly publishSteps: string;
}
