import type { ICheckChoice } from './i-check-choice.js';

/** What a component's screen knows of the monitor. */
export interface IMonitorView {
  /** Whether `status.yml` names a history to read. */
  isConnected: boolean;
  /** Whether a feed was read from it. */
  hasFeed: boolean;
  /** Every check of the monitor, and every other one that watches a component, by name. */
  choices: readonly ICheckChoice[];
}
