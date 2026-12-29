/** What came of reading a typed window (F50, look guide §8.1). */
export enum TypedWindowOutcome {
  /** Everything was read: there is a start and an end. */
  window = 'window',
  /** One date and time were read, where no window was asked for. */
  moment = 'moment',
  /** A date can be read in two ways, and the person has to choose the day. */
  question = 'question',
  /** At least one field cannot be read, or the end is not after the start. */
  problem = 'problem',
}
