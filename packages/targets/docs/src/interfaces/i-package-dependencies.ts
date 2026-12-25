/** A range as the user's JSON holds it: a string, unless it is a mistake. */
export type PackageRange = string | number | boolean | object | null;

/**
 * The part of a user's `package.json` that says what a site installs. The user writes the file, so a
 * range may be anything by mistake.
 */
export interface IPackageDependencies {
  /** The packages the site runs on, name to range. */
  readonly dependencies?: Readonly<Record<string, PackageRange>>;
  /** The packages only its development needs, name to range. */
  readonly devDependencies?: Readonly<Record<string, PackageRange>>;
}
