import type { ImportSource } from '../enums/import-source.enum.js';
import type { IImportContext } from './i-import-context.js';

/**
 * What `init` and `migrate` ask the import pipeline for (M19 design §3.1, §3.2, §4.2): the user's
 * choices, and the source `--from` named.
 */
export interface IImportPipelineRequest extends IImportContext {
  /** The source `--from` named, or `null` when the source is detected. */
  from: ImportSource | null;
}
