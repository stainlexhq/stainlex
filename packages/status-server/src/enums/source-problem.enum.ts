/** Why the service that a page is imported from could not be read (F50, design part 3 §13). */
export enum SourceProblem {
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
  /** The role of the key may not read something that the page needs. */
  roleRefused = 'roleRefused',
  /** The public page did not say what it shows. */
  publicPageUnread = 'publicPageUnread',
  /** Something it gave is not as this release knows it. */
  formUnknown = 'formUnknown',
  /** It answered something that this release cannot read. */
  answerUnknown = 'answerUnknown',
  /** It gave the same rows of a list again and again, or more pages than any account has. */
  listEndless = 'listEndless',
}
