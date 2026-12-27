import type { ImportSource } from '@stainlex/migrate';

import type { IBuildSourceRequest } from './i-build-source-request.js';
import type { IMigrateExportCheckRequest } from './i-migrate-export-check-request.js';

/**
 * What `stainlex migrate` asks the pipeline to report on (F46, F42).
 *
 * @remarks
 * It carries the run's inputs as a build request does, but nothing a build alone reads, and not
 * `failOn`: `migrate` always fails on an unsuppressed Error or Fatal.
 */
export interface IMigrateRequest extends Omit<IBuildSourceRequest, 'scratchOutputRoot'> {
  /**
   * `--write`: apply the import exactly as `init` does (M19 design §3.2, D183). Without it
   * `migrate` changes no file and its report previews the import.
   */
  isWrite: boolean;
  /** `--from <source>`: the source to import or preview, or `null` to detect it. */
  from: ImportSource | null;
  /** `--api <name>`: the API to import when the source holds several, or `null`. */
  apiName: string | null;
  /** `--target <t>...`: the targets of a source that names none; empty for its default. */
  targets: readonly string[];
  /** `--org <name>`: the organization to write, or `null` to take the source's. */
  org: string | null;
  /** `--allow-dirty` (the name is `importAllowDirtyFlag`'s): back up and change files git cannot restore. */
  isDirtyAllowed: boolean;
  /**
   * `--check-export`: also check the Stainless export (F46, M7 appendix §B). Without it no export
   * is read and the report is unchanged.
   */
  exportCheck: IMigrateExportCheckRequest | null;
}
