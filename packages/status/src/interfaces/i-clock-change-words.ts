/** What a screen says about a time that the clocks skip (F50, look guide §8.1). */
export interface ISkippedTimeWords {
  /** What is wrong, such as `01:30 does not exist on 28 March.` */
  readonly title: string;
  /** What became of the time. */
  readonly text: string;
}

/** The question about a time that happens twice, because the clocks go back (F50, look guide §8.1). */
export interface IRepeatedTimeWords {
  /** The question. */
  readonly question: string;
  /** The first of the two. */
  readonly first: string;
  /** The second. */
  readonly second: string;
}
