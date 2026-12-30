import type { ICheckPasses } from './i-check-passes.js';

/** What one location says about a check (F50, design part 2 §6.4). */
export interface ILocationVerdict {
  /** Whether the newest run that counts failed or was slow. */
  isFailingNow: boolean;
  /** Whether the failures that are not over yet confirm a failure. */
  isConfirmed: boolean;
  /** Whether failures in a row confirm it, and not only failures among passes. */
  isUnbroken: boolean;
  /** Whether every one of those runs was only slow. */
  isSlowOnly: boolean;
  /** The first of those failures, in milliseconds since 1970; `null` when there is none. */
  failingSince: number | null;
  /** The passes since; `null` while the newest run failed. */
  passes: ICheckPasses | null;
}
