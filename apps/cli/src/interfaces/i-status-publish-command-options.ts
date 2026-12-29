import type { IStatusWriteCommandOptions } from './i-status-write-command-options.js';

/** The flags of `stainlex status publish`, as commander parses them (F50, design appendix §C). */
export interface IStatusPublishCommandOptions extends Omit<IStatusWriteCommandOptions, 'tell'> {
  /** `--to`: another store than `publishTo` of `status.yml`. */
  to?: string;
  /** `--state`: the status database. */
  state: string;
}
