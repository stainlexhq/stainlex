/**
 * A scratch workspace for the `stainlex mcp` specs (M11 task 852): the acme fixture as a git repository with a
 * release tag, a later `feat:` commit and a local bare `origin`.
 */
export interface IMcpWorkspace {
  /** The workspace's absolute directory: the server's `--cwd`. */
  readonly directory: string;
  /** The absolute directory of the bare repository `origin` names; never a network remote. */
  readonly bareRemote: string;
}
