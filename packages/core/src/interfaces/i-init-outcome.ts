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
   * The config the project already had, relative and POSIX, when there was nothing to set up: `init`
   * then changed no file (R40). `null` when `init` did something.
   */
  existingConfigPath: string | null;
  /**
   * The configs every later command has to name with `--config`, relative and POSIX, because discovery
   * from the start directory finds none by itself; empty when it finds the config.
   */
  unnamedConfigPaths: readonly string[];
  /** What the import did, or `null` when no source was found and the config was guessed from the spec. */
  import: IImportSummary | null;
}
