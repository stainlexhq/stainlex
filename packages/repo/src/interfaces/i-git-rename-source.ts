/**
 * Where a file was renamed from (M19 design §4.6): the revision holding its bytes under the old
 * name, and that name.
 */
export interface IGitRenameSource {
  /** `HEAD` for a staged rename not yet committed, else the parent of the commit that renamed it. */
  revision: string;
  /** The file's POSIX path from the repository root before the rename. */
  path: string;
}
