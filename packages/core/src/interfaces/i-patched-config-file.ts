import type { IDiagnosticPatch } from './i-diagnostic-patch.js';

/**
 * The patches of one `lint --fix` run that target the same config file.
 */
export interface IPatchedConfigFile {
  /** The file, absolute and POSIX. */
  path: string;
  /** The file as the diagnostics name it, relative to the workspace root, for messages. */
  file: string;
  /** The patches, in diagnostic order. */
  patches: readonly IDiagnosticPatch[];
}
