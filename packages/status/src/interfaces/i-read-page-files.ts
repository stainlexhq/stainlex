import type { IPlannedFile } from './i-planned-file.js';

/** Files that were read from where a page is published (F50, design appendix §B, `publish --to`). */
export interface IReadPageFiles {
  /** The files, ready to be written elsewhere. */
  files: IPlannedFile[];
  /** The keys of those that could not be read, or that are not what was published. */
  unreadKeys: string[];
}
