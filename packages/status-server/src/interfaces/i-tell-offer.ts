/** How it stands with telling subscribers of something (F50, design part 2 §7). */
export interface ITellOffer {
  /**
   * How many people get a status update by email about it now; `null` when none goes out at all, because no test email has passed
   * yet.
   */
  readonly count: number | null;
}

/** What a form says about telling people besides how many there are. */
export interface ITellChoiceState {
  /** Whether they are to be told; `undefined` while nobody has chosen, which is as usual: they are. */
  readonly isTelling: boolean | undefined;
  /** Whether the form can still name components whose followers are not counted, because none is chosen yet. */
  readonly isOpenEnded?: boolean;
}
