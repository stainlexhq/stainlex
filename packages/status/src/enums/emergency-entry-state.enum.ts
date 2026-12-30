/** What became of a file of `emergency/` (F50, design part 1 §5.4): the values of the `state` column of `emergencyEntry`. */
export enum EmergencyEntryState {
  /** Its change is on the page as it was meant. */
  takenIn = 'takenIn',
  /** It did not fit, or cannot be read. It waits for a person, and its text may be on the page. */
  conflict = 'conflict',
  /** A person has decided about it. */
  decided = 'decided',
}
