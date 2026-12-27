import type { IStainlexCore } from '@stainlex/core';

import type { DiagnosticsReporterService } from '../services/diagnostics-reporter.service.js';

/**
 * The resolved inputs of one parse of the `stainlex` program, top-level or nested (M11 task 841): what it parses,
 * which pipeline and reporter it uses, the signal that interrupts it, and the run's set of live pipelines.
 */
export interface IProgramRunScope {
  /** This parse's own pipeline. */
  readonly stainlexCore: IStainlexCore;
  /** The process-style arguments, starting with the Node executable and the script. */
  readonly argv: readonly string[];
  /** Where the command runs. */
  readonly startDirectory: string;
  /** Aborted when the command must end: a signal, or a nested run's cancel. */
  readonly interruptSignal: AbortSignal;
  /** The only writer of this parse's output. */
  readonly reporter: DiagnosticsReporterService;
  /**
   * Every pipeline of the top-level run still running: its own and each nested one. Shared by every parse of the
   * run, so one SIGINT reaches them all.
   */
  readonly liveCores: Set<IStainlexCore>;
}
