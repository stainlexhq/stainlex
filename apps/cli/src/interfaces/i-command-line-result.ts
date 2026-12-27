import type { ExitCode } from '../enums/exit-code.enum.js';

/**
 * What a nested command line ended with: the exit code it decided and everything it printed, which never reaches
 * the process streams (M11 design v2 §2.3).
 */
export interface ICommandLineResult {
  /** The exit code the same command line typed at a shell would have exited with. */
  readonly exitCode: ExitCode;
  /** Everything the run wrote to standard output: under `--format json`, its one document. */
  readonly stdout: string;
  /** Everything the run wrote to standard error: usage errors, faults and notices. */
  readonly stderr: string;
}
