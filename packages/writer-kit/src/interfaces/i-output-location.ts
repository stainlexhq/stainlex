/** Where a target's files go. */
export interface IOutputLocation {
  /** The output path as the caller gave it, for messages. */
  outputPath: string;
  /** The absolute output path. */
  rootPath: string;
}
