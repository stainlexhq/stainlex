import type { IStainlexCore } from '@stainlex/core';

import type { ExitCode } from '../enums/exit-code.enum.js';
import type { ICommandLineResult } from './i-command-line-result.js';
import type { ICommandLine } from './i-command-line.js';
import type { IHostProcess } from './i-host-process.js';

/**
 * One command line's run, as the registered commands see it: the pipeline they call, where
 * stainlex was run, the exit code the command decides, the signal that interrupts it, and the way
 * to run another command line inside it.
 */
export interface ICommandRun {
  /** The pipeline, created once for the run. */
  stainlexCore: IStainlexCore;
  /** Where stainlex was run. */
  startDirectory: string;
  /** What was typed after `stainlex`, for a line that repeats the command. */
  commandArguments: readonly string[];
  /** The exit code so far: `0` until a command or a thrown error sets it. */
  exitCode: ExitCode;
  /** Aborted on the first SIGINT or SIGTERM, which ends a command that runs until stopped (`lint --watch`). */
  interruptSignal: AbortSignal;
  /** The process the run is in: `stainlex mcp` listens for its uncaught faults while it serves (D210). */
  hostProcess: IHostProcess;
  /**
   * Runs another command line in this process, with its own program, pipeline and buffered output, as `stainlex
   * mcp` runs a tool call (M11 design v2 §2.3).
   *
   * @param commandLine - the arguments, the absolute start directory and the signal that cancels this run only.
   * @returns the exit code and everything the run printed; nothing reaches the process streams.
   * @remarks
   * The nested pipeline joins the run's live cores while it runs, so the run's SIGINT or SIGTERM stops it and a
   * repeat signal kills it. It is stopped, then dropped from the set, on every way out.
   */
  runCommandLine(commandLine: ICommandLine): Promise<ICommandLineResult>;
  /**
   * Kills every live pipeline of the run at once and synchronously: its own and every nested one still running. The
   * stdin-close path of `stainlex mcp` calls it (M11 design v2 §2.4, D217).
   */
  killLiveCores(): void;
}
