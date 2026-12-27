/**
 * Where a Fern config file is, so the paths it names resolve and its findings point at it.
 */
export interface IFernFileLocation {
  /** The directory of the file, absolute and POSIX; the file's relative paths resolve from here. */
  directory: string;
  /** The file, absolute and POSIX. */
  file: string;
}
