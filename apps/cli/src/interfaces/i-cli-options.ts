import type { FailOnThreshold } from '@stainlex/diagnostics';

import type { OutputFormat } from '../enums/output-format.enum.js';

/**
 * The global flags, as commander parses them (F42).
 */
export interface ICliOptions {
  /** Every `--spec` given, in order. Empty when none was. */
  spec: string[];
  /** `--allow-remote-refs`: remote `$ref` documents may be fetched (D35). */
  allowRemoteRefs: boolean;
  /** The `--config` path, when given. */
  config?: string;
  /** `--format`; commander has already checked it is one of the choices. */
  format: OutputFormat;
  /** `--fail-on`; commander has already checked it is one of the choices (ruling G5). */
  failOn: FailOnThreshold;
  /** `--verbose`: report each discovery step and the resolved editions as Notes. */
  verbose: boolean;
  /** `--debug`: print the stack trace of an internal fault and each diagnostic's detail. */
  debug: boolean;
}
