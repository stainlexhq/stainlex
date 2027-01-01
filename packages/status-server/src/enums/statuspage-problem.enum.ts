/** Why Statuspage could not be read (F50, design part 3 §13). */
export enum StatuspageProblem {
  /** The key is wrong or has ended, or may not read the page. */
  keyRefused = 'keyRefused',
  /** The key's account has no page of this id. */
  pageMissing = 'pageMissing',
  /** The key's account has no page at all. */
  accountEmpty = 'accountEmpty',
  /** It said again and again that there were too many requests. */
  tooBusy = 'tooBusy',
  /** It did not answer, or only with a failure of its own, again and again. */
  noAnswer = 'noAnswer',
  /** It answered something that this release cannot read. */
  answerUnknown = 'answerUnknown',
  /** It gave the same rows of a list again and again, or more pages than any account has. */
  listEndless = 'listEndless',
}
