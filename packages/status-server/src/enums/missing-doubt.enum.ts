/** Why nobody is taken out although some are, or may be, missing in the list of a service (F50, the import from Instatus §5.2). */
export enum MissingDoubt {
  /** The key may not read the list, or it was not as expected. */
  refused = 'refused',
  /** The list was not read to its end, or only once. */
  unfinished = 'unfinished',
  /** The list has nobody. */
  empty = 'empty',
  /** Those who are here came from another page there. */
  otherPage = 'otherPage',
  /** Somebody stood in it twice, or two readings had other people: it changed while it was read, and nobody can tell who was left out. */
  unsteady = 'unsteady',
  /** More are missing than can be believed. */
  tooMany = 'tooMany',
}
