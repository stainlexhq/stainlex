import type { IMonitorCheckFile } from './i-monitor-check-file.js';

/**
 * One file the check-file writer is asked to create (F48, appendix 2 §J.5): a check file, `environments.yml` or the
 * Runscope import report. The importer (task 961) and `generate` (task 970) build these.
 */
export interface IPlannedFile {
  /** Where the file goes, relative to the writer's target directory. It must stay inside that directory. */
  path: string;
  /** The full file text, LF, already rendered (`toYaml` or the report text). */
  text: string;
  /** The document to validate against the check-file schema before writing; `null` for files that are not checks. */
  check: IMonitorCheckFile | null;
  /** The file's permissions, such as `0o600` for one that holds a key; left out for the usual ones. */
  mode?: number;
}
