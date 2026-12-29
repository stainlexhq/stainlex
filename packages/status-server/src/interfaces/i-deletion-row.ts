/** The change that deleted something, as the change log has it. */
export interface IDeletionRow {
  /** What was deleted. */
  readonly targetId: string;
  /** An `IChangeDetail` as JSON, with the name it had. */
  readonly detailJson: string;
}
