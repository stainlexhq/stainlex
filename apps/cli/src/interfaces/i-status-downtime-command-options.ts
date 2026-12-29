import type { IStatusWriteCommandOptions } from './i-status-write-command-options.js';

/** The flags of `status downtime start`, `finish` and `cancel`, as commander parses them (F50, design appendix §C). */
export interface IStatusDowntimeStepOptions extends IStatusWriteCommandOptions {
  /** `--message`: the text readers get. */
  message?: string;
}

/** The flags of `status downtime add`. */
export interface IStatusDowntimeAddOptions extends IStatusDowntimeStepOptions {
  /** Every `--component <name>`, in order. */
  component: string[];
  /** `--start`: when it starts, or `now`. */
  start: string;
  /** `--for`: how long it is. */
  for: string;
}

/** The flags of `status downtime change`. */
export interface IStatusDowntimeChangeOptions extends IStatusDowntimeStepOptions {
  /** `--start`: the new start. */
  start?: string;
  /** `--for`: the new length. */
  for?: string;
  /** `--extend`: how much later it ends. */
  extend?: string;
}
