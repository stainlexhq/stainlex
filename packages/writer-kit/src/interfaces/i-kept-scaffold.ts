import type { IOutputFile } from './i-output-file.js';

/**
 * A scaffold file that was not written, because the user has it or an equivalent, or has deleted it.
 */
export interface IKeptScaffold {
  /** What stainlex would have written. */
  file: IOutputFile;
  /** The user's text at the file's own path; `null` when only an equivalent or a link is there. */
  text: string | null;
  /** Whether an earlier build wrote or kept it and the user has since deleted it (ruling R64). */
  isDeletedByUser: boolean;
}
