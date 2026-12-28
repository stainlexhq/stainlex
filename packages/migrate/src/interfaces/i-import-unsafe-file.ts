import type { ImportUnsafeFileReason } from '../enums/import-unsafe-file-reason.enum.js';

/**
 * One file an import would change that git could not restore.
 */
export interface IImportUnsafeFile {
  /** The file, as a POSIX path from the working tree's root. */
  path: string;
  /** Why git could not restore it. */
  reason: ImportUnsafeFileReason;
}
