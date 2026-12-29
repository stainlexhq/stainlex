import type { IStatusWriteCommandOptions } from './i-status-write-command-options.js';

/** The flags of `status draft publish` and `dismiss`, as commander parses them (F50, design appendix §C). */
export interface IStatusDraftCommandOptions extends Pick<
  IStatusWriteCommandOptions,
  'dryRun' | 'tell'
> {
  /** Every `--component <name=status>`, in order; `dismiss` has none. */
  component?: string[];
  /** `--message`: the text readers get, in place of the draft's own. */
  message?: string;
  /** `--state`: investigating, identified or monitoring. */
  state?: string;
}
