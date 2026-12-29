import type { IStatusWriteCommandOptions } from './i-status-write-command-options.js';

/** The flags of `status incident open`, `update` and `resolve`, as commander parses them (F50, design appendix §C). */
export interface IStatusIncidentCommandOptions extends IStatusWriteCommandOptions {
  /** Every `--component <name=status>`, in order. */
  component: string[];
  /** `--message`: the text readers get. */
  message?: string;
  /** `--state`: investigating, identified or monitoring. */
  state?: string;
  /** `--started-at`: when the trouble began. */
  startedAt?: string;
  /** `--backfill`: whether it is over already. */
  backfill?: boolean;
}
