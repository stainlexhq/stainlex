/**
 * The part of a `package.json` of the user's that says how a project is installed. The user writes the file, so a
 * field may be anything by mistake.
 */
export interface IProjectManifest {
  /** The package's name. */
  readonly name?: string;
  /** The package's version. */
  readonly version?: string;
  /** The name and version, such as `pnpm@11.20.0`; anything else by mistake. */
  readonly packageManager?: string | number | boolean | object | null;
  /** The folders of an npm, Yarn or Bun workspace, as globs; anything else by mistake. */
  readonly workspaces?: WorkspaceGlobs | IWorkspacePackages | null;
}

/** Globs of folders, as the user's JSON holds them. */
export type WorkspaceGlobs = ReadonlyArray<string | number | boolean | object | null>;

/** The object form of `workspaces`, which Yarn 1 reads. */
export interface IWorkspacePackages {
  /** The folders of the workspace. */
  readonly packages?: WorkspaceGlobs;
}
