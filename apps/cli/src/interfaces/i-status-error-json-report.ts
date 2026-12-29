import type { IJsonReportError } from './i-json-report-error.js';
import type { IShellLines } from './i-shell-lines.js';

/** The `--format json` document of a `status` command that did not do what was asked (F50, design appendix §C). */
export interface IStatusErrorJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** What went wrong. */
  error: IJsonReportError & {
    /** The same command without the admin, when the admin does not answer; `null` when nothing is to be run. */
    commandLines: IShellLines | null;
  };
}
