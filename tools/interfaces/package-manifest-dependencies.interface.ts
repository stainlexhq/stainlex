/** The part of a `package.json` that says what is installed. */
export interface IPackageManifestDependencies {
  /** The direct dependencies, name to version range. */
  readonly dependencies?: Readonly<Record<string, string>>;
}
