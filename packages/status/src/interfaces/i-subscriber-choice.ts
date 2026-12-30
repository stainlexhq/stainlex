/** One component in the choice of what to hear of (F50, design part 2 §10.1). */
export interface ISubscriberChoice {
  /** The id of the component. */
  id: string;
  /** Its name, with its group where two have the same. */
  label: string;
  /** Whether the person chose it. */
  isChosen: boolean;
}
