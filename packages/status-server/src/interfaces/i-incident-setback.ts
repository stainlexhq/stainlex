/** Why a change to an incident was not made, for the person to look and decide (F50, design part 1 §4.2). */
export interface IIncidentSetback {
  /** What happened, in one short sentence. */
  title: string;
  /** What became of the person's own text, and what to do now. */
  text: string;
  /** What is wrong, by the name of the field, when a value has to be changed before it can be sent again. */
  errors: ReadonlyMap<string, string>;
}
