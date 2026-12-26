/** The folders of one run in a check workspace (M9 task 765). */
export interface ICheckWorkspaceRun {
  /** The run's own folder, deleted afterwards. */
  directory: string;
  /** The folder above it, whose `node_modules` holds the installed packages. */
  packagesDirectory: string;
}
