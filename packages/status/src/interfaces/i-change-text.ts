/** One named value of a change, such as an update's body, a component's name or a new status (F50, design part 1 §4.2). */
export interface IChangeText {
  /** Which field it is, such as `body`. */
  name: string;
  /** The field's value as text. The change log keeps it, so it is never a secret or a person's address. */
  text: string;
}
