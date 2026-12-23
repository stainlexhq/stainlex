import type { ICliOptions } from './i-cli-options.js';

/**
 * The global flags that change how the pretty output shows diagnostics: `--debug` (each diagnostic's
 * `detail`) and `--verbose` (every Note, instead of one line per Note code with a count). Every
 * reporter that prints diagnostics takes it as a parameter, never as state (D57).
 */
export type IDiagnosticDisplay = Pick<ICliOptions, 'debug' | 'verbose'>;
