import type { ImportSource } from '../enums/import-source.enum.js';
import type { IImportDetectRequest } from './i-import-detect-request.js';

/**
 * What the pipeline's detection step reads (M19 design §3.1, §4.5): where to look, the user's
 * `--from`, and whether stainlex already has its config there.
 */
export interface IImportDetectionRequest extends IImportDetectRequest {
  /** The source `--from` named, or `null` when the source is detected. */
  from: ImportSource | null;
  /**
   * Whether discovery from the start directory finds `stainlex.yml` (or its workspace pointer).
   * Foreign sources are then ignored, as their files are kept on purpose (design §4.4); a Stainless
   * source left beside it is still found, so a half-finished import resumes.
   */
  isStainlexConfigPresent: boolean;
}
