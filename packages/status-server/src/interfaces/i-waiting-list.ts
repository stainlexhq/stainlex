import type { SafeHtml } from '../services/safe-html.function.js';

/** What waits for somebody to decide, on Home (F50, design part 2 §9.1). */
export interface IWaitingList {
  /** The panels, ready to show. */
  panels: SafeHtml;
  /** Whether something may be wrong although no incident is open: a draft waits, or a change that did not fit. */
  isDoubtful: boolean;
}
