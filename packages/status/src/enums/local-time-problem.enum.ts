/**
 * Why a typed time or window could not be turned into a moment (F50, design part 2 §8.1).
 *
 * @remarks
 * A reading that carries a problem carries no moment, so a caller can never act on a guess.
 */
export enum LocalTimeProblem {
  /** The zone is not an IANA zone name that this runtime knows. */
  invalidZone = 'invalidZone',
  /** The text is not `YYYY-MM-DDTHH:mm`, with optional seconds and an optional `Z` or `+HH:mm` offset, or names a day or hour that does not exist. */
  invalidText = 'invalidText',
  /** The window's end is not after its start. */
  endBeforeStart = 'endBeforeStart',
}
