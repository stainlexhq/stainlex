import type { IStatusWriteCommandOptions } from './i-status-write-command-options.js';

/** The flags of `stainlex status publish`, as commander parses them (F50, design appendix §C). */
export interface IStatusPublishCommandOptions extends Omit<IStatusWriteCommandOptions, 'tell'> {
  /** `--to`: another store than `publishTo` of `status.yml`. */
  to?: string;
  /** `--allow-older`: publish to another store also when nobody can read the page of today. */
  allowOlder?: boolean;
  /** `--plain`: leave out the team's own CSS, header and footer. */
  plain?: boolean;
  /** `--state`: the status database. */
  state: string;
}
