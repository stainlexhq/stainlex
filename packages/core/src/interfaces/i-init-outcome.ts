import type { IImportSummary } from '@stainlex/migrate';

import type { IBuildOutcome } from './i-build-outcome.js';

/**
 * How `init` ended: the diagnostic pass over the config it wrote, and what it wrote.
 *
 * @remarks
 * `diagnostics` holds the findings of the guess (such as `Name/Collision`) and of the pass over the
 * written config, in the collector's order. `isFailing` follows `--fail-on`, as for `lint`.
 */
export interface IInitOutcome extends IBuildOutcome {
  /** The config written, relative to the start directory and POSIX, or `null` when none was (an invalid spec). */
  configPath: string | null;
  /** The workspace file written, relative to the start directory, or `null` when none was. */
  workspaceFilePath: string | null;
  /**
   * The changed lines between the existing config and the one written beside it, `-` for a line only
   * in the existing config and `+` for one only in the new; `null` when `init` wrote the first config.
   */
  diff: string | null;
  /** What the import did, or `null` when no source was found and the config was guessed from the spec. */
  import: IImportSummary | null;
}
