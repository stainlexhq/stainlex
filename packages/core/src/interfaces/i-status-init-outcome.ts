import type { IMonitorWriteOutcome } from '@stainlex/monitor';

/** What `status init` did (F50, design part 1 §0.1): the files, as every command that writes files reports them. */
export interface IStatusInitOutcome extends IMonitorWriteOutcome {
  /** Where the page will be. */
  publicUrl: string;
  /** The one line that starts the page and prints the sign-in link; `null` when nothing was written. */
  nextCommand: string | null;
}
