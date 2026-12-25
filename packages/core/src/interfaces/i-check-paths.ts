/** The two folders a target's check command can name (`checkedSdkPathToken`, `checkConfigDirectoryToken`). */
export interface ICheckPaths {
  /** The SDK being checked: an absolute operating-system path. */
  sdkPath: string;
  /** The folder of its check-only configs, the same. */
  configDirectory: string;
}
