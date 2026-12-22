import type { IQuorumCheckVerdict } from './i-quorum-check-verdict.js';

/**
 * How far a run's quorum got (F48 M17, design 2 §9 item 8): the verdicts reached so far, kept when the bound ends the
 * wait, and the signal that stops it starting more.
 */
export interface IQuorumProgress {
  /** Each settled check's verdict, by name. */
  settled: Map<string, IQuorumCheckVerdict>;
  /** Aborts when the run is interrupted or the bound is reached. */
  signal: AbortSignal;
  /** The run's id, which a created claim names. */
  runId: string;
}
