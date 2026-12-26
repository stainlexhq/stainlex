/** Why a check could not run, for its Warning. */
export interface IUncheckedCause {
  /** The Warning's diagnostic code. */
  readonly code: string;
  /** The reason, worded to follow "was written but not checked: ". */
  readonly reason: string;
}
