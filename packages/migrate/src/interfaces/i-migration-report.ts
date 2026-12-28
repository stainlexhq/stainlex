import type { IResolvedEditions } from '@stainlex/config';

import type { IClassifiedKey } from './i-classified-key.js';
import type { IImportSummary } from './i-import-summary.js';
import type { IMigrationFinding } from './i-migration-finding.js';
import type { IMigrationInputs } from './i-migration-inputs.js';
import type { IMigrationResult } from './i-migration-result.js';
import type { IMigrationSummary } from './i-migration-summary.js';

/**
 * The migration report: compatibility mode §6's six sections, plus the result.
 *
 * @remarks
 * It is the JSON document of `stainlex migrate --format json` (without the CLI's `schemaVersion`)
 * and the data the Markdown is written from. `inputs` and `editions` are `null` when the run
 * stopped before it knew them (discovery failed, or the config did not validate); the findings
 * then say why.
 */
export interface IMigrationReport {
  /** Section 1, inputs. */
  inputs: IMigrationInputs | null;
  /** Section 2, the effective editions. */
  editions: IResolvedEditions | null;
  /** Section 3, summary counts. */
  summary: IMigrationSummary;
  /** Section 3, every config key once, in source order. */
  keys: readonly IClassifiedKey[];
  /** Section 3, every extension once, by name. */
  extensions: readonly IClassifiedKey[];
  /** Section 4, one row per diagnostic, by severity, file, line and code. */
  findings: readonly IMigrationFinding[];
  /** Section 5, the keys and extensions tied to a hosted service, in the order listed above. */
  hostedServices: readonly IClassifiedKey[];
  /** Section 6, what to run next. */
  nextSteps: readonly string[];
  /** The verdict. */
  result: IMigrationResult;
  /**
   * The import `migrate` planned or applied (M19 design §3.2), or `null` when there is no source
   * to import; the Markdown's **Files** and **Outside the repository** sections.
   */
  import: IImportSummary | null;
}
