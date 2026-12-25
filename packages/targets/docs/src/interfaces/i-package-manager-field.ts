/** The part of a user's `package.json` that names its package manager. */
export interface IPackageManagerField {
  /** The name and version, such as `pnpm@11.20.0`; anything else by mistake. */
  readonly packageManager?: string | number | boolean | object | null;
}
