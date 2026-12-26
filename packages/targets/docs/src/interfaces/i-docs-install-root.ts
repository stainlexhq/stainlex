/** Where the install of a docs site keeps its lockfile (M20 task 1553). */
export interface IDocsInstallRoot {
  /** The absolute path of the folder: the site, or the root of the workspace it is in. */
  readonly path: string;
  /** The package manager whose lockfile is there: `npm`, `pnpm`, `yarn` or `bun`; `null` when there is none. */
  readonly lockfileOwner: string | null;
  /** Whether it is the root of a pnpm workspace. */
  readonly isPnpmWorkspace: boolean;
}
