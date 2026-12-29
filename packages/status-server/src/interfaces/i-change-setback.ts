/** Why a change was not saved although nothing is wrong with it: the person looks again and decides (F50, design part 1 §4.2). */
export interface IChangeSetback {
  /** What happened, in one short sentence. */
  title: string;
  /** What to do now. */
  text: string;
  /**
   * The fields the person left as they were and somebody else has changed. The form shows the new values of these, so that
   * saving it does not take the other's change back.
   */
  untouchedFields: ReadonlySet<string>;
}
