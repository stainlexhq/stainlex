/** The part of an installed package's `package.json` the runtime reads. */
export interface IPackageManifest {
  /** The installed version. */
  readonly version: string;
}
