/** One file or folder copied from the SDK into a check workspace (M9 task 765). */
export interface ICheckWorkspaceCopy {
  /** The POSIX path in the SDK. */
  readonly from: string;
  /** The POSIX path in the workspace. */
  readonly to: string;
}
