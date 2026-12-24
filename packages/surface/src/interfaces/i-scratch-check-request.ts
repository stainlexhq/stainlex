import type { IToolCommand } from '@stainlex/writer-kit';

import type { ICheckEnvironment } from './i-check-environment.js';
import type { IBaselineCommandScopeResolver } from './i-baseline-command-scope-resolver.js';
import type { IScratchConfigBuilder } from './i-scratch-config-builder.js';
import type { IScratchFile } from './i-scratch-file.js';

/**
 * A check to run in a throwaway directory: files written there, then commands run in it.
 */
export interface IScratchCheckRequest {
  /** A directory copied into the scratch directory first (without `node_modules` or `.git`), or `null` for an empty one. */
  readonly seedDirectory: string | null;
  /** The files written over the seed, in order. */
  readonly files: readonly IScratchFile[];
  /**
   * Builds check-only config files, written to a second directory outside the scratch directory, where
   * the commands then run; `null`, or a builder that returns none, runs them in the scratch directory.
   */
  readonly buildConfigFiles: IScratchConfigBuilder | null;
  /** The commands run in the scratch directory, in order; every one runs whatever the earlier ones did. */
  readonly commands: readonly IToolCommand[];
  /** Adds the scratch tree's own arguments and variables to each command; omitted, none are added. */
  readonly commandScope?: IBaselineCommandScopeResolver;
  /** The Python check environment the commands run on instead of `PATH`; omitted, none is used. */
  readonly checkEnvironment?: ICheckEnvironment;
}
