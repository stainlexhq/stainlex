/**
 * The part of a user's `package.json` that says what a site installs. The user writes the file, so a
 * range may be a number by mistake.
 */
export interface IPackageDependencies {
  /** The packages the site runs on, name to range. */
  readonly dependencies?: Readonly<Record<string, string | number>>;
  /** The packages only its development needs, name to range. */
  readonly devDependencies?: Readonly<Record<string, string | number>>;
}
