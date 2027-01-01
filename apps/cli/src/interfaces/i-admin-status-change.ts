import type { EmergencyFile, ISiteModel } from '@stainlex/status';

/** A change that was made through the admin, or would be, ready to be printed (F50, design appendix §C). */
export interface IAdminStatusChange {
  /** The admin. */
  adminAddress: string;
  /** What names the same admin in another command. */
  adminArguments: readonly string[];
  /** The change. Its id is the one it has in the change log. */
  change: EmergencyFile;
  /** Whether the admin has it; `false` for a dry run. */
  isSaved: boolean;
  /** Why readers do not get it, and what helps, in the admin's words; `null` when it is published as usual. */
  publishingProblem: string | null;
  /**
   * How many people get an email about it; `null` while the admin sends none, and left out for a change of which nobody is told.
   */
  peopleTold?: number | null | undefined;
  /** The page as it is now, or would be; `null` when the admin saved the change and then did not answer. */
  page: ISiteModel | null;
  /** The update that came with the change; `null` for one without a text. */
  updateId: string | null;
  /** Where readers see it. */
  publicAddress: string;
  /** What was understood of the times that were typed. */
  readBack: readonly string[];
}
