/** What a change did, as the change log says it (F50, design appendix §D, screen 9). */
export interface IChangeDeed {
  /** The words before what it was done to. */
  before: string;
  /** The words after it; left out for none. */
  after?: string;
  /** Whether the thing is not named, because the words say it already. */
  isAlone?: boolean;
}
