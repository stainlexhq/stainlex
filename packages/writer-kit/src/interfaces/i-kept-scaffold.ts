import type { IOutputFile } from './i-output-file.js';

/** A scaffold file that was not written, because the user already has it or an equivalent. */
export interface IKeptScaffold {
  /** What stainlex would have written. */
  file: IOutputFile;
  /** The user's text at the file's own path; `null` when only an equivalent or a link is there. */
  text: string | null;
}
