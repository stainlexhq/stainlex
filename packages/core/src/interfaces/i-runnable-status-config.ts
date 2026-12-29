import type { IStatusConfig } from '@stainlex/status';

/** The settings of a status page that can run (F50, design appendix §B): the three without which nothing can are there. */
export interface IRunnableStatusConfig extends IStatusConfig {
  /** Where readers go. */
  publicUrl: string;
  /** Where the team goes. */
  adminUrl: string;
  /** The public store. */
  publishTo: string;
}
